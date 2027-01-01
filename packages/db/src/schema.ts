import {
  pgTable,
  uuid,
  text,
  bigint,
  timestamp,
  integer,
  smallint,
  boolean,
  jsonb,
} from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name"),
  email: text("email").unique(),
  // better-auth user model: emailVerified is BOOLEAN (z.boolean().default(false)),
  // NOT a timestamp. Verification tokens live in the `verification` table.
  emailVerified: boolean("emailVerified").default(false).notNull(),
  image: text("image"),
  password: text("password"),
  role: text("role").default("user").notNull(), // user | support | finance | owner
  twoFactorEnabled: boolean("twoFactorEnabled").default(false).notNull(),
  twoFactorSecret: text("twoFactorSecret"),
  // better-auth admin plugin required columns
  banned: boolean("banned").default(false).notNull(),
  banReason: text("banReason"),
  banExpires: timestamp("banExpires", { mode: "date" }),
  createdAt: timestamp("createdAt", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updatedAt", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => user.id),
  expiresAt: timestamp("expiresAt", { mode: "date" }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  activeOrganizationId: text("activeOrganizationId"),
  impersonatedBy: text("impersonatedBy"), // better-auth admin plugin: set when an admin impersonates
  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).defaultNow(),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => user.id),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt", { mode: "date" }),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt", {
    mode: "date",
  }),
  scope: text("scope"),
  idToken: text("idToken"),
  password: text("password"),
  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  userId: text("userId").references(() => user.id),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt", { mode: "date" }).notNull(),
  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).defaultNow(),
});

export const twoFactor = pgTable("twoFactor", {
  id: text("id").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => user.id),
  secret: text("secret").notNull(),
  backupCodes: text("backupCodes").notNull(), // JSON array string
  verified: boolean("verified").default(true).notNull(),
  failedVerificationCount: integer("failedVerificationCount").default(0).notNull(),
  lockedUntil: timestamp("lockedUntil", { mode: "date" }),
  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).defaultNow(),
});

export const twoFactorBackupCodes = pgTable("twoFactorBackupCodes", {
  id: text("id").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => user.id),
  code: text("code").notNull(),
  used: boolean("used").default(false).notNull(),
  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow(),
});

export const wallets = pgTable("wallets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id),
  availableKobo: bigint("available_kobo", { mode: "bigint" })
    .notNull()
    .default(0n),
  heldKobo: bigint("held_kobo", { mode: "bigint" })
    .notNull()
    .default(0n),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const ledgerEntries = pgTable("ledger_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  walletId: uuid("wallet_id")
    .notNull()
    .references(() => wallets.id),
  type: text("type").notNull(), // deposit | hold | capture | release | refund | adjustment
  amountKobo: bigint("amount_kobo", { mode: "bigint" }).notNull(),
  reasonCode: text("reason_code"), // no_sms_received | otp_expired | user_canceled | provider_error | out_of_stock | price_guard_exceeded | smm_canceled | smm_partial | admin_manual_refund
  referenceId: text("reference_id"), // order id / deposit id
  referenceType: text("reference_type"), // order | deposit | refund | adjustment
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  status: text("status").notNull().default("pending"), // pending | canceling | received | captured | released | refunded | expired | cancelled | needs_reconcile
  // Pricing snapshot (never mutated after creation)
  upstreamCurrency: text("upstream_currency").notNull().default("usd"),
  upstreamCostMinor: bigint("upstream_cost_minor", { mode: "bigint" }).notNull(),
  fxRateMicroNgN: bigint("fx_rate_micro_ngn", { mode: "bigint" }).notNull(),
  spreadBps: integer("spread_bps").notNull().default(1200),
  pricingTier: text("pricing_tier").notNull(), // standard | premium | override
  pricingRuleId: text("pricing_rule_id").references(() => pricingRules.id),
  flatFeeKobo: bigint("flat_fee_kobo", { mode: "bigint" }).notNull(),
  markupBps: integer("markup_bps").notNull(),
  landedCostKobo: bigint("landed_cost_kobo", { mode: "bigint" }).notNull(),
  chargedKobo: bigint("charged_kobo", { mode: "bigint" }).notNull(),
  // Upstream provider tracking (Phase 4)
  upstreamProvider: text("upstream_provider"), // herosms | tigersms | smspool
  upstreamOrderId: text("upstream_order_id"),
  phoneNumber: text("phone_number"), // masked/purged after 30-day retention TTL
  otpCode: text("otp_code"), // masked/purged after 30-day retention TTL
  reasonCode: text("reason_code"), // no_sms_received | otp_expired | user_canceled | provider_error | out_of_stock | price_guard_exceeded | ...
  needsReconcile: boolean("needs_reconcile").notNull().default(false),
  dispatchedAt: timestamp("dispatched_at", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const providerBalances = pgTable("provider_balances", {
  provider: text("provider").primaryKey(), // herosms | tigersms | smspool | jap | morethanpanel
  currency: text("currency").notNull(), // usd
  balanceMinor: bigint("balance_minor", { mode: "bigint" }).notNull(), // integer cents for OTP; micro-USD (1e6) for SMM
  fetchedAt: timestamp("fetched_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const providerCircuits = pgTable("provider_circuits", {
  provider: text("provider").primaryKey(), // herosms | tigersms | smspool | jap | morethanpanel
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  cooldownUntil: timestamp("cooldown_until", { mode: "date" }),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

// --- Phase 6: Overwatch FX + provider toggles ---

export const fxRates = pgTable("fx_rates", {
  id: text("id").primaryKey().default("usd_ngn"), // currency pair key
  baseRateMicroNgN: bigint("base_rate_micro_ngn", { mode: "bigint" }).notNull(),
  spreadBps: integer("spread_bps").notNull().default(1200), // +12% default
  manualOverrideMicroNgN: bigint("manual_override_micro_ngn", { mode: "bigint" }),
  source: text("source"), // exchangerate-api | jsdelivr | cloudflare | frankfurter | manual
  fetchedAt: timestamp("fetched_at", { mode: "date" }),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const providerSettings = pgTable("provider_settings", {
  provider: text("provider").primaryKey(), // herosms | tigersms | smspool | jap | morethanpanel
  isEnabled: boolean("is_enabled").notNull().default(true),
  modeOverride: text("mode_override"), // mock | live_test | live (null = use env)
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

// --- Phase 5: SMM ---

export const smmServices = pgTable("smm_services", {
  id: uuid("id").defaultRandom().primaryKey(),
  category: text("category").notNull(), // e.g. "instagram_followers"
  metric: text("metric").notNull(), // e.g. "followers", "likes"
  serviceName: text("service_name").notNull(),
  type: text("type").notNull().default("Default"), // restrict v1 to "Default"
  japServiceId: integer("jap_service_id"), // JAP (SMM-A) numeric service ID
  moreThanPanelServiceId: integer("morethanpanel_service_id"), // MoreThanPanel (SMM-B)
  min: integer("min"),
  max: integer("max"),
  refill: boolean("refill").notNull().default(false),
  cancel: boolean("cancel").notNull().default(false),
  rateMicroUsd: bigint("rate_micro_usd", { mode: "bigint" }), // rate per 1,000 units (micro-USD)
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

// --- Phase 4: OTP service catalog (curated; per-provider service IDs) ---

export const otpServices = pgTable("otp_services", {
  id: uuid("id").defaultRandom().primaryKey(),
  serviceKey: text("service_key").notNull().unique(), // e.g. "whatsapp"
  displayName: text("display_name").notNull(),
  countryCode: integer("country_code").notNull().default(0), // 234 = NG; 0 = any
  tier: text("tier").notNull().default("standard"), // standard | premium
  herosmsServiceId: text("herosms_service_id"), // HeroSMS (OTP-A)
  tigersmsServiceId: text("tigersms_service_id"), // Tiger SMS (OTP-B)
  smspoolService: text("smspool_service"), // SMSPool (OTP-C)
  upstreamCostCents: integer("upstream_cost_cents").notNull(), // integer USD cents
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const smmOrders = pgTable("smm_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id),
  status: text("status").notNull().default("pending"), // pending | in_progress | processing | completed | partial | canceled | needs_reconcile
  provider: text("provider"), // jap | morethanpanel (internal, never shown to customer)
  serviceId: integer("service_id"), // provider-specific numeric service ID
  upstreamOrderId: bigint("upstream_order_id", { mode: "bigint" }), // panel's numeric order ID (action=add → { order })
  smmServiceId: uuid("smm_service_id").references(() => smmServices.id),
  metric: text("metric").notNull(),
  link: text("link").notNull(), // raw target URL
  linkNormalized: text("link_normalized").notNull(), // normalized URL for overlap checks
  quantity: bigint("quantity", { mode: "bigint" }).notNull(),
  // Upstream cost (micro-USD, 1e6 integer scale — never floats)
  rateMicroUsd: bigint("rate_micro_usd", { mode: "bigint" }).notNull(),
  chargeMicroUsd: bigint("charge_micro_usd", { mode: "bigint" }),
  startCount: bigint("start_count", { mode: "bigint" }),
  remains: bigint("remains", { mode: "bigint" }),
  // Customer pricing snapshot (integer kobo, never mutated after creation)
  upstreamCurrency: text("upstream_currency").notNull().default("usd"),
  fxRateMicroNgN: bigint("fx_rate_micro_ngn", { mode: "bigint" }).notNull(),
  spreadBps: integer("spread_bps").notNull().default(1200),
  pricingTier: text("pricing_tier").notNull(),
  pricingRuleId: text("pricing_rule_id").references(() => pricingRules.id),
  flatFeeKobo: bigint("flat_fee_kobo", { mode: "bigint" }).notNull(),
  markupBps: integer("markup_bps").notNull(),
  landedCostKobo: bigint("landed_cost_kobo", { mode: "bigint" }).notNull(),
  chargedKobo: bigint("charged_kobo", { mode: "bigint" }).notNull(),
  // Refund / reconciliation
  reasonCode: text("reason_code"), // smm_canceled | smm_partial | ...
  needsReconcile: boolean("needs_reconcile").notNull().default(false),
  refundedKobo: bigint("refunded_kobo", { mode: "bigint" }),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const failoverAuditEvents = pgTable("failover_audit_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id"),
  fromProvider: text("from_provider").notNull(),
  toProvider: text("to_provider").notNull(),
  reason: text("reason").notNull(), // insufficient_balance | circuit_breaker_cooldown | stale_balance | pre_order_refusal
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const pricingRules = pgTable("pricing_rules", {
  id: text("id").primaryKey(),
  category: text("category").notNull(), // otp | rental | smm
  tier: text("tier").notNull(), // standard | premium
  serviceKey: text("service_key"),
  countryCode: text("country_code"),
  flatFeeKobo: bigint("flat_fee_kobo", { mode: "bigint" }).notNull(),
  markupBps: integer("markup_bps").notNull(),
  roundingStepKobo: bigint("rounding_step_kobo", { mode: "bigint" }).notNull(),
  fixedOverrideKobo: bigint("fixed_override_kobo", { mode: "bigint" }),
  isActive: integer("is_active").notNull().default(1),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

export const idempotencyKeys = pgTable("idempotency_keys", {
  key: text("key").primaryKey(),
  provider: text("provider").notNull(),
  eventId: text("event_id").notNull(),
  status: text("status").notNull().default("pending"), // pending | processed | failed
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  processedAt: timestamp("processed_at", { mode: "date" }),
});

export const deposits = pgTable("deposits", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => user.id),
  amountKobo: bigint("amountKobo", { mode: "bigint" }).notNull(),
  status: text("status").notNull().default("pending"), // pending | succeeded | failed | expired | underpaid
  bachsCheckoutId: text("bachsCheckoutId"), // Bachs checkout session ID
  bachsEventId: text("bachsEventId"), // Last processed event ID (evt_...)
  gatewayFeeKobo: bigint("gatewayFeeKobo", { mode: "bigint" }), // Fee reported by Bachs in webhook
  paymentMethodType: text("paymentMethodType"), // NGN_BANK_TRANSFER | NGN_OPAY
  createdAt: timestamp("createdAt", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updatedAt", { mode: "date" })
    .defaultNow()
    .notNull(),
  expiresAt: timestamp("expiresAt", { mode: "date" }), // Checkout expiry (30 min from creation)
});

// --- Phase 4b: Long-term number rentals (docs/05 §"Long-Term Number Rentals") ---

export const rentals = pgTable("rentals", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id),
  status: text("status").notNull().default("pending"), // pending | active | expired | cancelled | refunded | needs_reconcile
  // Product/provider mapping (INTERNAL — never expose on customer surfaces)
  upstreamProvider: text("upstream_provider").notNull().default("smspool"), // smspool | herosms (future backup)
  productId: text("product_id").notNull(),
  productType: smallint("product_type").notNull().default(0), // 0 = non-extendable, 1 = extendable
  serviceId: text("service_id"),
  serviceName: text("service_name"),
  upstreamOrderId: text("upstream_order_id"), // SMSPool rental_code (NULL until provisioned)
  phoneNumber: text("phone_number"), // PII — mask/purge after 30-day retention TTL (TODO: purge job)
  // Duration
  days: integer("days").notNull(),
  extendedDays: integer("extended_days").notNull().default(0),
  // Customer pricing snapshot (immutable after creation — same contract as orders)
  upstreamCurrency: text("upstream_currency").notNull().default("usd"),
  upstreamCostMinor: bigint("upstream_cost_minor", { mode: "bigint" }).notNull(), // integer USD cents
  fxRateMicroNgN: bigint("fx_rate_micro_ngn", { mode: "bigint" }).notNull(),
  spreadBps: integer("spread_bps").notNull().default(1200),
  pricingTier: text("pricing_tier").notNull(), // standard | premium
  pricingRuleId: text("pricing_rule_id").references(() => pricingRules.id),
  flatFeeKobo: bigint("flat_fee_kobo", { mode: "bigint" }).notNull(),
  markupBps: integer("markup_bps").notNull(),
  landedCostKobo: bigint("landed_cost_kobo", { mode: "bigint" }).notNull(),
  chargedKobo: bigint("charged_kobo", { mode: "bigint" }).notNull(),
  extensionChargedKobo: bigint("extension_charged_kobo", { mode: "bigint" })
    .notNull()
    .default(0n),
  // In-flight extension intent (hold placed → captured/released). Not part
  // of the immutable pricing snapshot; lets the worker reconcile a timed-out
  // extension so a stranded hold can never leak.
  pendingExtensionDays: integer("pending_extension_days").notNull().default(0),
  pendingExtensionKobo: bigint("pending_extension_kobo", { mode: "bigint" })
    .notNull()
    .default(0n),
  // Per-product refund metadata (MANDATORY — docs/05)
  isRefundable: smallint("is_refundable").notNull().default(0), // 0 | 1
  refundWithinHours: integer("refund_within_hours").notNull().default(0),
  refundMinDays: integer("refund_min_days").notNull().default(0),
  // Lifecycle
  expiresAt: timestamp("expires_at", { mode: "date" }),
  reminderSent48h: boolean("reminder_sent_48h").notNull().default(false),
  reminderSent24h: boolean("reminder_sent_24h").notNull().default(false),
  // Client idempotency (exact-once purchase replay)
  idempotencyKey: text("idempotency_key"),
  // Refund / reconciliation
  refundedKobo: bigint("refunded_kobo", { mode: "bigint" }),
  reasonCode: text("reason_code"), // user_canceled | provider_error | out_of_stock | price_guard_exceeded | ...
  needsReconcile: boolean("needs_reconcile").notNull().default(false),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

// APPEND-ONLY (app convention — never UPDATE/DELETE stored rows).
export const rentalMessages = pgTable("rental_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  rentalId: uuid("rental_id")
    .notNull()
    .references(() => rentals.id),
  upstreamMessageId: text("upstream_message_id").notNull().unique(), // SMSPool message ID or evt:<event_id>
  rawSms: text("raw_sms").notNull(),
  otpCode: text("otp_code"), // locally extracted via regex (nullable)
  receivedAt: timestamp("received_at", { mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});

// --- Worker liveness heartbeats (migration 0015) ---------------------------
//
// Each poller loop UPSERTs a row after its runs (write-throttled to ~30s per
// loop in the worker). Read by GET /api/overwatch/health for per-loop
// freshness; the worker ALSO mirrors liveness to external dead-man switches
// (Uptime Kuma push monitors / healthchecks.io) via the HEARTBEAT_PINGS env.
// UPSERTed by design — this is operational state, not ledger data.
export const workerHeartbeats = pgTable("worker_heartbeats", {
  loop: text("loop").primaryKey(), // poll-orders | poll-smorders | poll-rentals | poll-balances | reconcile-deposits | retention-purge
  lastRunAt: timestamp("last_run_at", { mode: "date" }).notNull(),
  lastStatus: text("last_status").notNull().default("ok"), // ok | error
  lastError: text("last_error"), // truncated error message (never secrets)
  runCount: bigint("run_count", { mode: "bigint" }).notNull().default(0n),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .notNull(),
});
