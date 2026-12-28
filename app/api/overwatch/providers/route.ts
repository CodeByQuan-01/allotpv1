import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET/PATCH /api/overwatch/providers — Provider Toggles (Phase 6).
 *
 * GET  → per-provider: effective mode (override ?? env), enabled flag,
 *        circuit-breaker state, cached balance + age, webhook health hint.
 * PATCH → toggle is_enabled and/or mode_override.
 *
 * Provider names are INTERNAL (Overwatch-only) — never surfaced to customers.
 * Customer-facing labels remain Option A/B/C.
 */

const ALL_PROVIDERS = ["herosms", "tigersms", "smspool", "jap", "morethanpanel"] as const;
type ProviderName = (typeof ALL_PROVIDERS)[number];

const VALID_MODES = ["mock", "live_test", "live"] as const;

function envMode(name: ProviderName): string {
  const key =
    name === "jap"
      ? "PROVIDER_MODE_JAP"
      : name === "morethanpanel"
        ? "PROVIDER_MODE_MORETHANPANEL"
        : `PROVIDER_MODE_${name.toUpperCase()}`;
  const v = process.env[key];
  return (VALID_MODES as readonly string[]).includes(v ?? "") ? (v as string) : "mock";
}

export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  const [settings, circuits, balances] = await Promise.all([
    db.select().from(schema.providerSettings),
    db.select().from(schema.providerCircuits),
    db.select().from(schema.providerBalances),
  ]);

  const settingsMap = new Map(settings.map((s) => [s.provider, s]));
  const circuitMap = new Map(circuits.map((c) => [c.provider, c]));
  const balanceMap = new Map(balances.map((b) => [b.provider, b]));

  const now = Date.now();
  const providers = ALL_PROVIDERS.map((name) => {
    const setting = settingsMap.get(name);
    const circuit = circuitMap.get(name);
    const balance = balanceMap.get(name);
    const effMode = setting?.modeOverride ?? envMode(name);
    const inCooldown =
      circuit?.cooldownUntil !== null &&
      circuit?.cooldownUntil !== undefined &&
      circuit.cooldownUntil.getTime() > now;
    const balanceAgeMs = balance ? now - balance.fetchedAt.getTime() : null;

    return {
      provider: name,
      isEnabled: setting?.isEnabled ?? true,
      effectiveMode: effMode,
      modeOverride: setting?.modeOverride ?? null,
      envMode: envMode(name),
      consecutiveFailures: circuit?.consecutiveFailures ?? 0,
      inCooldown,
      cooldownUntil: circuit?.cooldownUntil?.toISOString() ?? null,
      balance: balance
        ? {
            currency: balance.currency,
            balanceMinor: (balance.balanceMinor as bigint).toString(),
            fetchedAt: balance.fetchedAt.toISOString(),
            ageMs: balanceAgeMs,
            stale: balanceAgeMs !== null && balanceAgeMs > 30 * 60 * 1000,
          }
        : null,
    };
  });

  return NextResponse.json({ providers });
}

export async function PATCH(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  let body: {
    provider?: string;
    is_enabled?: boolean;
    mode_override?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status:400 });
  }

  const { provider, is_enabled, mode_override } = body;

  if (!provider || !(ALL_PROVIDERS as readonly string[]).includes(provider)) {
    return NextResponse.json(
      { error: `provider must be one of: ${ALL_PROVIDERS.join(", ")}` },
      { status: 400 },
    );
  }

  if (mode_override !== undefined && mode_override !== null) {
    if (!(VALID_MODES as readonly string[]).includes(mode_override)) {
      return NextResponse.json(
        { error: `mode_override must be one of: ${VALID_MODES.join(", ")} (or null to use env)` },
        { status: 400 },
      );
    }
  }

  // Upsert the provider setting
  const existing = await db
    .select()
    .from(schema.providerSettings)
    .where(eq(schema.providerSettings.provider, provider))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(schema.providerSettings).values({
      provider,
      isEnabled: is_enabled ?? true,
      modeOverride: mode_override ?? null,
      updatedAt: new Date(),
    });
  } else {
    const updates: Partial<typeof existing[0]> = { updatedAt: new Date() };
    if (is_enabled !== undefined) updates.isEnabled = is_enabled;
    if (mode_override !== undefined) updates.modeOverride = mode_override;
    await db
      .update(schema.providerSettings)
      .set(updates)
      .where(eq(schema.providerSettings.provider, provider));
  }

  const [updated] = await db
    .select()
    .from(schema.providerSettings)
    .where(eq(schema.providerSettings.provider, provider))
    .limit(1);

  return NextResponse.json({
    ok: true,
    provider,
    isEnabled: updated.isEnabled,
    modeOverride: updated.modeOverride,
    effectiveMode: updated.modeOverride ?? envMode(provider as ProviderName),
  });
}
