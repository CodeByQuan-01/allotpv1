# **1\. Non-Negotiable Architecture Rules**

* **The ledger is the single source of truth.**  
  * Store all money as **integer kobo (`bigint`)**. **Never use floats** for money, prices, refunds, or balances.  
  * `ledger_entries` is **append-only**. Never `UPDATE` or `DELETE` a row—fix mistakes with a reversing entry.  
  * Entry types: `deposit`, `hold`, `capture`, `release`, `refund`, `adjustment`.  
  * Purchase flow: **`hold`** on order creation → **`capture`** on delivery → **`release` / `refund`** on failure, expiry, cancel, or partial delivery.  
  * Balance check \+ debit **must** execute in a single Postgres transaction with a **row lock** (`SELECT ... FOR UPDATE`) so concurrent clicks cannot double-spend.  
  * Every wallet refund goes **strictly to the non-withdrawable wallet**, never back to card/bank.  
* **Exact-once processing.**  
  * Every external event (Bachs webhook by event.id `evt_...`, HeroSMS webhook, Tiger SMS webhook, SMSPool webhook by `X-SMSPool-Event-Id`, order creation request) must have a `UNIQUE` idempotency key in Postgres. Duplicate already-processed webhooks return `200 OK` immediately and do nothing; on DB or internal processing errors, return HTTP 5xx so the provider retries (never swallow failures as 200).  
* **Database-mediated access only.**  
  * Browsers/customers **only ever poll our database**, never upstream providers. Never expose provider names (`HeroSMS`, `Tiger SMS`, `SMSPool`, `JustAnotherPanel/JAP`, `MoreThanPanel`) or USD upstream costs to customers. Use anonymized labels (`Option A — Standard`, `Option B — Backup`, `Option C — High Success`). SMM anonymized customer-facing labels: Option A — Standard, Option B — Backup (internal mapping only: Option A \= JAP, Option B \= MoreThanPanel — NEVER display provider names to customers).

