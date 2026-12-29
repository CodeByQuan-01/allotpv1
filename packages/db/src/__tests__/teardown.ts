import { pool, seedPricingRules, truncateTables } from "./setup";

/**
 * Vitest 5 globalSetup teardown — leave the shared dev DB healthy after the
 * suite. Referenced via `globalSetup` in vitest.config.ts; Vitest picks up
 * the NAMED `teardown` export and runs it after all tests (a default export
 * would instead be treated as the pre-suite `setup`, so this file must not
 * have one).
 *
 * Tests leave residue behind: orders rows still reference pricing_rules via
 * pricing_rule_id, and the last suite to run seeds only its own 3-rule
 * subset — so a bare `TRUNCATE TABLE pricing_rules` fails the FK check and
 * manual testing / DAST runs would find a broken rule set. Reuse the
 * suite's own truncateTables() (CASCADE-ordered, same table list the tests
 * use in beforeAll) and restore the canonical 6 rules afterwards.
 */
export async function teardown() {
  await truncateTables();
  await seedPricingRules();
  await pool.end();
}