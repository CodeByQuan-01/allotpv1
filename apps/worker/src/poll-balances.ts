import { db, schema } from "@allotp/db";
import {
  HeroSmsProvider,
  TigerSmsProvider,
  SmsPoolProvider,
  type OtpProviderName,
} from "@allotp/providers";

/**
 * Poll-balances worker.
 *
 * Poll upstream balances every 10 minutes and persist
 * { provider, currency, balance_minor, fetched_at } in Postgres.
 *
 * HeroSMS action=getBalance, Tiger SMS action=getBalance,
 * SMSPool POST /request/balance.
 *
 * Treat any cached balance older than 30 minutes as stale: the waterfall
 * pre-flight check blocks new dispatches to that provider until refreshed.
 */

const herosms = new HeroSmsProvider();
const tigersms = new TigerSmsProvider();
const smspool = new SmsPoolProvider();

const PROVIDERS: Array<{ name: OtpProviderName; getBalance: () => Promise<{ currency: "usd"; balanceMinor: number }> }> = [
  { name: "herosms", getBalance: () => herosms.getBalance() },
  { name: "tigersms", getBalance: () => tigersms.getBalance() },
  { name: "smspool", getBalance: () => smspool.getBalance() },
];

/**
 * Poll a single provider's balance and persist to Postgres.
 * balanceMinor is integer USD cents for OTP providers.
 */
async function pollProvider(name: OtpProviderName, getBalance: () => Promise<{ currency: "usd"; balanceMinor: number }>): Promise<void> {
  try {
    const result = await getBalance();
    await db
      .insert(schema.providerBalances)
      .values({
        provider: name,
        currency: result.currency,
        balanceMinor: BigInt(result.balanceMinor),
        fetchedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.providerBalances.provider,
        set: {
          currency: result.currency,
          balanceMinor: BigInt(result.balanceMinor),
          fetchedAt: new Date(),
        },
      });
    console.log(`[poll-balances] ${name}: $${(result.balanceMinor / 100).toFixed(2)}`);
  } catch (error) {
    console.error(`[poll-balances] ${name} failed:`, error);
    // Do NOT update fetchedAt on failure — stale detection still works
  }
}

/**
 * Poll all OTP provider balances. Runs every 10 minutes.
 */
export async function pollAllBalances(): Promise<void> {
  await Promise.allSettled(PROVIDERS.map((p) => pollProvider(p.name, p.getBalance)));
}

export function startPollBalancesWorker(): void {
  console.log("[poll-balances] Worker started (every 10 minutes)");

  // Run immediately, then every 10 minutes
  pollAllBalances().catch((err) => console.error("[poll-balances] Initial run error:", err));
  setInterval(() => {
    pollAllBalances().catch((err) => console.error("[poll-balances] Scheduled run error:", err));
  }, 10 * 60 * 1000);
}
