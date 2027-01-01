import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET/PATCH /api/overwatch/pricing — pricing tier controls (Phase 6,
 * docs/10 §7, BACKEND-ISSUES #5).
 *
 * Edits `pricing_rules` rows: the standard/premium tier knobs
 * (flat_fee_kobo / markup_bps / rounding_step_kobo / fixed_override_kobo /
 * is_active) for OTP, SMM, and rental categories, including per-service
 * override rows (rows with service_key set).
 *
 * GET   → all pricing rules (admin view)
 * PATCH → { id, flatFeeKobo?, markupBps?, roundingStepKobo?,
 *           fixedOverrideKobo?, isActive? }
 *
 * Identity fields (category / tier / service_key / country_code) are
 * immutable — create/delete rows via SQL seed, not this route. New orders
 * snapshot pricing at creation; existing orders are never repriced.
 */

/** Non-negative integer string (kobo amounts, bigint mode).
 *  15-digit cap (P2-4): unbounded digit strings overflow int8 (PG 22003). */
const NON_NEG_INT = /^(0|[1-9][0-9]{0,14})$/;
/** Positive integer string (rounding step divides — must be ≥ 1). */
const POS_INT = /^[1-9][0-9]{0,14}$/;

function ruleToJson(t: typeof schema.pricingRules.$inferSelect) {
  return {
    id: t.id,
    category: t.category,
    tier: t.tier,
    serviceKey: t.serviceKey,
    countryCode: t.countryCode,
    flatFeeKobo: (t.flatFeeKobo as bigint).toString(),
    markupBps: t.markupBps,
    roundingStepKobo: (t.roundingStepKobo as bigint).toString(),
    fixedOverrideKobo:
      (t.fixedOverrideKobo as bigint | null)?.toString() ?? null,
    isActive: t.isActive === 1,
    updatedAt: t.updatedAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  const rules = await db.select().from(schema.pricingRules);
  rules.sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      a.tier.localeCompare(b.tier) ||
      (a.serviceKey ?? "").localeCompare(b.serviceKey ?? ""),
  );
  return NextResponse.json({ rules: rules.map(ruleToJson) });
}

export async function PATCH(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  let body: {
    id?: string;
    flatFeeKobo?: string;
    markupBps?: number;
    roundingStepKobo?: string;
    fixedOverrideKobo?: string | null;
    isActive?: boolean;
    // Immutable identity fields — rejected if sent (docs: rows are seeded).
    category?: unknown;
    tier?: unknown;
    serviceKey?: unknown;
    countryCode?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  for (const field of ["category", "tier", "serviceKey", "countryCode"] as const) {
    if (body[field] !== undefined) {
      return NextResponse.json(
        { error: `${field} is immutable — pricing rule identity cannot be edited` },
        { status: 400 },
      );
    }
  }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const [existing] = await db
    .select()
    .from(schema.pricingRules)
    .where(eq(schema.pricingRules.id, id))
    .limit(1);
  if (!existing) {
    return NextResponse.json({ error: "Pricing rule not found" }, { status: 404 });
  }

  const updates: Partial<typeof existing> = { updatedAt: new Date() };
  let changed = false;

  if (body.flatFeeKobo !== undefined) {
    if (typeof body.flatFeeKobo !== "string" || !NON_NEG_INT.test(body.flatFeeKobo)) {
      return NextResponse.json(
        { error: "flatFeeKobo must be a non-negative integer string" },
        { status: 400 },
      );
    }
    updates.flatFeeKobo = BigInt(body.flatFeeKobo);
    changed = true;
  }

  if (body.markupBps !== undefined) {
    if (
      !Number.isInteger(body.markupBps) ||
      body.markupBps < 0 ||
      body.markupBps > 10000
    ) {
      return NextResponse.json(
        { error: "markupBps must be an integer 0–10000" },
        { status: 400 },
      );
    }
    updates.markupBps = body.markupBps;
    changed = true;
  }

  if (body.roundingStepKobo !== undefined) {
    if (
      typeof body.roundingStepKobo !== "string" ||
      !POS_INT.test(body.roundingStepKobo)
    ) {
      return NextResponse.json(
        { error: "roundingStepKobo must be a positive integer string" },
        { status: 400 },
      );
    }
    updates.roundingStepKobo = BigInt(body.roundingStepKobo);
    changed = true;
  }

  if (body.fixedOverrideKobo !== undefined) {
    if (
      body.fixedOverrideKobo === null ||
      body.fixedOverrideKobo === ""
    ) {
      updates.fixedOverrideKobo = null;
    } else if (
      typeof body.fixedOverrideKobo === "string" &&
      NON_NEG_INT.test(body.fixedOverrideKobo)
    ) {
      updates.fixedOverrideKobo = BigInt(body.fixedOverrideKobo);
    } else {
      return NextResponse.json(
        { error: "fixedOverrideKobo must be a non-negative integer string or null" },
        { status: 400 },
      );
    }
    changed = true;
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") {
      return NextResponse.json(
        { error: "isActive must be a boolean" },
        { status: 400 },
      );
    }
    updates.isActive = body.isActive ? 1 : 0;
    changed = true;
  }

  if (!changed) {
    return NextResponse.json(
      {
        error:
          "No editable fields — send at least one of flatFeeKobo, markupBps, roundingStepKobo, fixedOverrideKobo, isActive",
      },
      { status: 400 },
    );
  }

  await db
    .update(schema.pricingRules)
    .set(updates)
    .where(eq(schema.pricingRules.id, id));

  const [updated] = await db
    .select()
    .from(schema.pricingRules)
    .where(eq(schema.pricingRules.id, id))
    .limit(1);

  return NextResponse.json({ ok: true, rule: ruleToJson(updated!) });
}
