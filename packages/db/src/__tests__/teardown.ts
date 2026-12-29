import { pool, seedPricingRules } from "./setup";

/**
 * globalTeardown — leave the shared dev DB healthy after the suite.
 *
 * The ledger tests TRUNCATE pricing_rules and pricing.test then seeds only
 * its own 3-rule subset, so without this the DB is left with 3 rules and
 * rental / smm-premium resolution breaks for manual testing and DAST runs.
 * Restore the canonical 6 rules (migration 0001 values, identical to
 * seedPricingRules) after every run.
 */
export default async function teardown() {
  await pool.query("TRUNCATE TABLE pricing_rules");
  await seedPricingRules();
  await pool.end();
}