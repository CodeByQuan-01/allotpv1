import { db, schema } from "@allotp/db";
import {
  HeroSmsProvider,
  TigerSmsProvider,
  SmsPoolProvider,
  type OtpProviderName,
} from "@allotp/providers";
import { recordHeartbeat, pingHeartbeatUrls } from "./heartbeat";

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
    // Do NOT update fetchedAt on failure — stale detection still works.
    // Re-throw so pollAllBalances can surface the failure to the heartbeat;
    // Promise.allSettled keeps the other providers isolated regardless.
    throw error;
  }
}

/**
 * Poll all OTP provider balances. Runs every 10 minutes.
 *
 * Every provider is polled to completion (allSettled isolation is preserved),
 * but if ANY provider failed this tick the first failure is re-thrown so the
 * worker heartbeat records lastStatus='error' instead of silently reporting
 * ok. Per-provider errors are still logged individually above.
 */
export async function pollAllBalances(): Promise<void> {
  const results = await Promise.allSettled(
    PROVIDERS.map((p) => pollProvider(p.name, p.getBalance)),
  );
  const failed = results.find(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  if (failed) {
    throw failed.reason instanceof Error
      ? failed.reason
      : new Error(String(failed.reason));
  }
}

/**
 * Start the balances worker. Returns a stop handle (clears the interval) for
 * graceful shutdown. The heartbeat is recorded after every run settles —
 * 10-minute ticks write ~1 DB write each (well under the throttle floor).
 */
export function startPollBalancesWorker(): () => void {
  console.log("[poll-balances] Worker started (every 10 minutes)");

  // Run immediately, then every 10 minutes
  const run = async () => {
    let ok = true;
    let error: unknown;
    try {
      await pollAllBalances();
    } catch (err) {
      ok = false;
      error = err;
      console.error("[poll-balances] Run error:", err);
    }
    await recordHeartbeat("poll-balances", { ok, error });
    pingHeartbeatUrls("poll-balances", ok);
  };
  void run();
  const timer = setInterval(() => void run(), 10 * 60 * 1000);
  return () => clearInterval(timer);
}
