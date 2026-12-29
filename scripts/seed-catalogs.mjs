#!/usr/bin/env node
/**
 * DEV/TEST ONLY — seeds EXAMPLE catalog services so the order flow can be
 * exercised against the local mock providers.
 *
 * ⚠️ This is NOT a migration and is NEVER run in production. Real provider
 *    service IDs are curated by Quan in Overwatch. Running this against a
 *    production DB would insert placeholder rows — don't.
 *
 * Idempotent: re-running won't duplicate (ON CONFLICT / NOT EXISTS), and it
 * will not overwrite rows you have already curated.
 *
 * Usage:
 *   DATABASE_URL=postgres://allotp:allotp@localhost:5433/allotp node scripts/seed-catalogs.mjs
 *   # or: pnpm db:seed
 */
import { Pool } from "pg";

const connectionString =
  process.env.DATABASE_URL ?? "postgres://allotp:allotp@localhost:5433/allotp";
const pool = new Pool({ connectionString });

// Example OTP services — service IDs are placeholders that the MOCK providers
// accept. Replace with real HeroSMS/TigerSMS/SMSPool IDs before going live.
const OTP_EXAMPLES = [
  // service_key, display_name, country, tier, herosms, tigersms, smspool, upstream_cost_cents
  ["whatsapp", "WhatsApp", 234, "premium", "whatsapp", "whatsapp", "whatsapp", 30],
  ["telegram", "Telegram", 234, "standard", "telegram", "telegram", "telegram", 20],
  ["google", "Google", 0, "premium", "google", "google", "google", 25],
  ["chatgpt", "ChatGPT / OpenAI", 0, "premium", "openai", "openai", "openai", 40],
];

// Example SMM services — rate_micro_usd is per 1,000 units (micro-USD, 1e6).
const SMM_EXAMPLES = [
  // category, metric, service_name, jap_id, mtp_id, min, max, refill, cancel, rate_micro_usd
  ["instagram_followers", "instagram_followers", "Instagram Followers", 101, 201, 100, 100000, true, true, 900000],
  ["instagram_likes", "instagram_likes", "Instagram Likes", 102, 202, 50, 50000, false, false, 800000],
  ["tiktok_followers", "tiktok_followers", "TikTok Followers", 201, 301, 100, 200000, true, true, 1500000],
];

async function main() {
  let otpSeeded = 0;
  for (const [key, name, country, tier, h, t, s, cost] of OTP_EXAMPLES) {
    const r = await pool.query(
      `INSERT INTO otp_services
         (service_key, display_name, country_code, tier, herosms_service_id, tigersms_service_id, smspool_service, upstream_cost_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (service_key) DO NOTHING`,
      [key, name, country, tier, h, t, s, cost],
    );
    otpSeeded += r.rowCount;
  }

  let smmSeeded = 0;
  for (const [cat, metric, name, jap, mtp, min, max, refill, cancel, rate] of SMM_EXAMPLES) {
    const r = await pool.query(
      `INSERT INTO smm_services
         (category, metric, service_name, type, jap_service_id, morethanpanel_service_id, min, max, refill, cancel, rate_micro_usd)
       SELECT $1,$2,$3,'Default',$4,$5,$6,$7,$8,$9,$10
       WHERE NOT EXISTS (SELECT 1 FROM smm_services WHERE service_name = $3)`,
      [cat, metric, name, jap, mtp, min, max, refill, cancel, rate],
    );
    smmSeeded += r.rowCount;
  }

  const otp = await pool.query("SELECT COUNT(*)::int AS c FROM otp_services");
  const smm = await pool.query("SELECT COUNT(*)::int AS c FROM smm_services");
  console.log(
    `Seeded ${otpSeeded} new OTP + ${smmSeeded} new SMM example services. ` +
      `Catalog now: ${otp.rows[0].c} OTP, ${smm.rows[0].c} SMM.`,
  );
  await pool.end();
}

main().catch((e) => {
  console.error("Seed failed:", e.message);
  process.exit(1);
});
