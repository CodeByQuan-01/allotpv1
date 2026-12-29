/**
 * verify-live.ts — validates real provider credentials against the LIVE APIs.
 *
 * Dev/ops tool (safe to commit — contains NO keys; reads them from env).
 * For each provider it makes a READ-ONLY getBalance call (spends nothing) and
 * reports OK/FAILED. Keys are never printed.
 *
 * Usage (from repo root):
 *   pnpm verify:providers
 *
 * Requires the keys to be filled in .env.local first.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { HeroSmsProvider } from "../src/otp/herosms";
import { TigerSmsProvider } from "../src/otp/tigersms";
import { SmsPoolProvider } from "../src/otp/smspool";
import { JapProvider } from "../src/smm/jap";
import { MoreThanPanelProvider } from "../src/smm/morethanpanel";

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- Load .env.local from the repo root (packages/providers/scripts → root) ---
const envPath = resolve(__dirname, "../../../.env.local");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
} else {
  console.warn(`⚠️  No .env.local found at ${envPath} — using process env only.`);
}

// --- Force LIVE mode for this run (ignore mock flags) ---
for (const p of ["HEROSMS", "TIGERSMS", "SMSPOOL"]) {
  process.env[`PROVIDER_MODE_${p}`] = "live_test";
}
process.env.PROVIDER_MODE_JAP = "live_test";
process.env.PROVIDER_MODE_MORETHANPANEL = "live_test";

const has = (v: string | undefined) => Boolean(v && v.trim().length > 0);

interface Check {
  label: string;
  keyEnv: string;
  run: () => Promise<{ usd: string }>;
}

const checks: Check[] = [
  {
    label: "HeroSMS (OTP-A)",
    keyEnv: "HEROSMS_API_KEY",
    run: async () => {
      const b = await new HeroSmsProvider().getBalance();
      return { usd: `$${(Number(b.balanceMinor) / 100).toFixed(2)} (USD cents)` };
    },
  },
  {
    label: "Tiger SMS (OTP-B)",
    keyEnv: "TIGERSMS_API_KEY",
    run: async () => {
      const b = await new TigerSmsProvider().getBalance();
      return { usd: `$${(Number(b.balanceMinor) / 100).toFixed(2)} (USD cents)` };
    },
  },
  {
    label: "SMSPool (OTP-C)",
    keyEnv: "SMSPOOL_API_KEY",
    run: async () => {
      const b = await new SmsPoolProvider().getBalance();
      return { usd: `$${(Number(b.balanceMinor) / 100).toFixed(2)} (USD cents)` };
    },
  },
  {
    label: "JAP (SMM-A)",
    keyEnv: "JAP_API_KEY",
    run: async () => {
      const b = await new JapProvider().getBalance();
      return { usd: `$${(Number(b.balanceMicroUsd) / 1_000_000).toFixed(5)} (micro-USD)` };
    },
  },
  {
    label: "MoreThanPanel (SMM-B)",
    keyEnv: "MORETHANPANEL_API_KEY",
    run: async () => {
      const b = await new MoreThanPanelProvider().getBalance();
      return { usd: `$${(Number(b.balanceMicroUsd) / 1_000_000).toFixed(5)} (micro-USD)` };
    },
  },
];

async function main() {
  console.log("\n=== Live provider verification (read-only getBalance) ===\n");
  let ok = 0;
  let failed = 0;
  let skipped = 0;

  for (const c of checks) {
    if (!has(process.env[c.keyEnv])) {
      console.log(`○ ${c.label}: SKIPPED — ${c.keyEnv} not set in .env.local`);
      skipped++;
      continue;
    }
    try {
      const r = await c.run();
      console.log(`✓ ${c.label}: OK — balance ${r.usd}`);
      ok++;
    } catch (e) {
      // Never print the key; only the error message.
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`✗ ${c.label}: FAILED — ${msg.slice(0, 160)}`);
      failed++;
    }
  }

  // Bachs (payments) — read-only settings check if a key is present.
  if (has(process.env.BACHS_SECRET_KEY)) {
    try {
      const { getCheckoutSettings } = await import("../src/bachs");
      const s = await getCheckoutSettings();
      console.log(
        `✓ Bachs: OK — fee_preference=${s.fee_preference ?? "(unset)"} (should be "customer_pays")`,
      );
      ok++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`✗ Bachs: FAILED — ${msg.slice(0, 160)}`);
      failed++;
    }
  } else {
    console.log("○ Bachs: SKIPPED — BACHS_SECRET_KEY not set");
    skipped++;
  }

  console.log(`\n=== ${ok} OK · ${failed} failed · ${skipped} skipped ===\n`);
  if (failed > 0) {
    console.log("Fix the failed providers (check keys / account status), then re-run.\n");
    process.exit(1);
  }
  if (skipped === checks.length + 1) {
    console.log("No keys set yet. Fill them into .env.local, then re-run.\n");
  } else if (ok > 0) {
    console.log(
      "All present keys work. When ready, flip PROVIDER_MODE_* mock → live_test in .env.local.\n",
    );
  }
  process.exit(0);
}

main();
