import { createServer } from "node:http";
import { createHmac } from "node:crypto";

/**
 * Fake SMSPool — native REST API with all documented quirks.
 *
 * Simulates:
 * - POST /purchase/sms (response=v2 → { success, orders, failed, message })
 *   - Idempotency-Key header: 24h replay returns original response + Idempotent-Replay: true
 *   - Concurrent repeats → 409 IDEMPOTENCY_IN_PROGRESS
 *   - success: 0 requests do NOT consume the key
 *   - cost_in_cents integer alongside string cost
 * - POST /sms/cancel — CRITICAL TRAP: both refunded AND archived return 200 success:1;
 *   inspect action: "refunded" | "archived"
 * - POST /request/balance → { "balance": "5.00" }
 * - POST /sms/check → statuses 1 pending, 3 complete, 6 refunded
 * - POST /request/active → all active orders at once (batch polling)
 * - GET /up → 200 { status: "ok", db: true, cache: true }
 * - Mixed HTTP 200 failures: { success: 0, message, type }
 * - Typed errors: switch on type, never message text
 *
 * Long-term rentals (RentProvider — docs/05 §"Long-Term Number Rentals"):
 * - POST /rental/retrieve_all (type 0|1 required) — single_service /
 *   single_service_extend are JSON strings for single-service products,
 *   null otherwise; per-product refund metadata (is_refundable 0/1,
 *   refund_within hours, refund_min_days)
 * - POST /rental/retrieve_services, /rental/retrieve_pricing (pricing +
 *   extend maps), /rental/service_price (HTTP 200 success:0 error case!),
 *   /rental/stock (id, days, optional service_id)
 * - POST /purchase/rental — Idempotency-Key honored like /purchase/sms;
 *   creates a rental (expiresAt = now + days), decrements balance by cost;
 *   response is a superset carrying cost/cost_in_cents (integer cents)
 * - POST /rental/retrieve (active), /rental/retrieve_history (non-refunded
 *   incl. expired), /rental/history (audit log), /rental/info
 * - POST /rental/retrieve_messages — stored messages; rentalMessageFetches
 *   counter lets tests assert the adapter's client-side 3s throttle
 * - POST /rental/refund (respects is_refundable + zero-SMS; moves balance
 *   back; marks rental refunded), /rental/extend (adds days, charges),
 *   /rental/reset (400 for non-resettable types)
 *
 * Test control endpoints:
 * - POST /__mock/set_balance { balance: "10.00" }
 * - POST /__mock/set_out_of_stock { enabled: true|false }
 * - POST /__mock/deliver_code { orderId, code }
 * - POST /__mock/emit_rental_sms { rentalCode, message?, sender? }
 *   → injects a message and returns a rental.sms-shaped webhook payload
 *   (event, event_id, phonenumber, rental_code, full_sms, timestamp,
 *   unix_timestamp) for later webhook tests
 * - GET  /__mock/state
 */

const state = {
  balance: 50.0,
  outOfStock: false,
  orders: new Map(), // orderId -> { phone, costCents, status, code }
  nextOrderId: 3000,
  idempotencyKeys: new Map(), // key -> { response, createdAt, inProgress }
  // --- Long-term rentals ---
  rentals: new Map(), // rentalCode -> { code, productId, phone, days, purchasedAtMs, expiresAt, costCents, ... , refunded, messages }
  nextRentalCode: 7000,
  rentalHistory: [], // audit log entries { ID, action, cost, rental, timestamp }
  nextRentalHistoryId: 1,
  nextRentalMessageId: 1,
  rentalMessageFetches: 0, // counts upstream /rental/retrieve_messages calls (throttle tests)
};

/**
 * Long-term rental catalog — mirrors the SMSPool /rental/retrieve_all shape:
 * - pricing: { "<days>": "<usd>" } total price per duration (USD strings)
 * - isRefundable (0/1), refundWithin (hours), refundMinDays (days)
 * - singleService / singleServiceExtend: JSON strings for single-service
 *   products, null otherwise (the documented quirk)
 * - resettable: false → /rental/reset returns 400 (non-resettable type)
 */
const RENTAL_PRODUCTS = [
  {
    id: "101",
    name: "Nigeria — Telegram Rental (1-7 days)",
    region: "Nigeria",
    tag: "otp-c",
    pool: 7,
    priority: 1,
    type: 0, // non-extendable
    pricing: { "1": "1.50", "7": "7.00" },
    extend: {},
    isRefundable: 1,
    refundWithin: 2, // hours
    refundMinDays: 0, // no floor
    singleService: { ID: 950, name: "Telegram", pool: 7 },
    singleServiceExtend: null,
    services: null, // derived from singleService
    resettable: true,
    stock: 5,
  },
  {
    id: "102",
    name: "Indonesia — Multi-Service Rental (extendable)",
    region: "Indonesia",
    tag: "otp-c",
    pool: 7,
    priority: 2,
    type: 1, // extendable
    pricing: { "1": "2.00", "3": "5.00", "7": "10.00", "28": "30.00", "30": "32.00" },
    extend: { "1": "1.20", "7": "7.00", "28": "25.00" },
    isRefundable: 1,
    refundWithin: 2, // hours
    // Spec example: short durations (1/3/7/15-day) below refund_min_days 28
    // are NEVER refundable even with zero SMS received.
    refundMinDays: 28,
    singleService: null,
    singleServiceExtend: null,
    services: [
      { ID: 950, name: "Telegram", pool: 7 },
      { ID: 951, name: "WhatsApp", pool: 7 },
      { ID: 952, name: "Google", pool: 8 },
    ],
    resettable: true,
    stock: 3,
  },
  {
    id: "103",
    name: "UK — Single-Service Extendable Rental (non-refundable)",
    region: "United Kingdom",
    tag: "otp-c",
    pool: 9,
    priority: 3,
    type: 1, // extendable
    pricing: { "7": "3.00", "28": "9.00" },
    extend: { "7": "2.50" },
    isRefundable: 0, // never refundable → refund_within 0, refund_min_days 0
    refundWithin: 0,
    refundMinDays: 0,
    singleService: { ID: 960, name: "Signal", pool: 9 },
    // Single-service extendable: the extend variant carries its own service JSON
    singleServiceExtend: { ID: 960, name: "Signal", pool: 9 },
    services: [{ ID: 960, name: "Signal", pool: 9 }],
    resettable: false, // /rental/reset → 400 (exercises the typed-error path)
    stock: 2,
  },
];

function rentalProductById(id) {
  return RENTAL_PRODUCTS.find((p) => String(p.id) === String(id ?? ""));
}

function rentalProductServices(product) {
  return product.services ?? (product.singleService ? [product.singleService] : []);
}

function sendJson(res, obj, status = 200, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(obj));
}

function parseForm(body) {
  const params = new URLSearchParams(body);
  return Object.fromEntries(params.entries());
}

export function createSmspoolMockServer() {
  return createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;

    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      route(req, res, url, path, body);
    });
  });
}

function route(req, res, url, path, body) {
  // --- Test control endpoints ---
  if (path === "/__mock/set_balance" && req.method === "POST") {
    const { balance } = JSON.parse(body || "{}");
    state.balance = parseFloat(balance ?? "50.00");
    sendJson(res, { ok: true });
    return;
  }
  if (path === "/__mock/set_out_of_stock" && req.method === "POST") {
    const { enabled } = JSON.parse(body || "{}");
    state.outOfStock = Boolean(enabled);
    sendJson(res, { ok: true });
    return;
  }
  if (path === "/__mock/deliver_code" && req.method === "POST") {
    const { orderId, code } = JSON.parse(body || "{}");
    const order = state.orders.get(String(orderId));
    if (order) {
      order.status = 3; // complete
      order.code = code ?? "789012";
    }
    sendJson(res, { ok: true });
    return;
  }
  if (path === "/__mock/emit_rental_sms" && req.method === "POST") {
    const { rentalCode, message, sender } = JSON.parse(body || "{}");
    const rental = state.rentals.get(String(rentalCode));
    if (!rental) {
      sendJson(res, { ok: false, error: "unknown rental code" }, 404);
      return;
    }
    const id = state.nextRentalMessageId++;
    const entry = {
      id,
      message: message ?? "Your verification code is: 654321",
      sender: sender ?? "+12025550142",
      timestamp: new Date().toISOString(),
    };
    rental.messages.push(entry);
    // rental.sms-shaped webhook payload generator for later webhook tests:
    // full_sms only (no pre-extracted code field) — run the OTP regex locally.
    sendJson(res, {
      ok: true,
      webhook: {
        event: "rental.sms",
        event_id: `evt_${rental.code}_${id}`,
        phonenumber: rental.phone,
        rental_code: rental.code,
        full_sms: entry.message,
        timestamp: entry.timestamp,
        unix_timestamp: Math.floor(Date.now() / 1000),
      },
    });
    return;
  }
  if (path === "/__mock/state" && req.method === "GET") {
    sendJson(res, {
      balance: state.balance,
      outOfStock: state.outOfStock,
      orders: Object.fromEntries(state.orders),
      rentals: Object.fromEntries(state.rentals),
      rentalMessageFetches: state.rentalMessageFetches,
    });
    return;
  }

  // --- Health check (no auth) ---
  if (path === "/up" && req.method === "GET") {
    sendJson(res, { status: "ok", db: true, cache: true });
    return;
  }

  // --- Auth check ---
  const authHeader = req.headers["authorization"] ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    sendJson(res, { success: 0, type: "INVALID_KEY", message: "Invalid API key" }, 401);
    return;
  }

  const form = parseForm(body);

  switch (path) {
    case "/purchase/sms":
      handlePurchaseSms(req, res, form);
      break;
    case "/sms/cancel":
      handleCancel(req, res, form);
      break;
    case "/sms/check":
      handleCheck(req, res, form);
      break;
    case "/request/active":
      handleActive(req, res);
      break;
    case "/request/balance":
      sendJson(res, { balance: state.balance.toFixed(2) });
      break;
    // --- Long-term rentals ---
    case "/rental/retrieve_all":
      handleRentalCatalog(req, res, form);
      break;
    case "/rental/retrieve_services":
      handleRentalServices(req, res, form);
      break;
    case "/rental/retrieve_pricing":
      handleRentalPricing(req, res, form);
      break;
    case "/rental/service_price":
      handleRentalServicePrice(req, res, form);
      break;
    case "/rental/stock":
      handleRentalStock(req, res, form);
      break;
    case "/purchase/rental":
      handlePurchaseRental(req, res, form);
      break;
    case "/rental/retrieve":
      handleRentalRetrieve(req, res);
      break;
    case "/rental/retrieve_history":
      handleRentalRetrieveHistory(req, res);
      break;
    case "/rental/history":
      sendJson(res, state.rentalHistory);
      break;
    case "/rental/info":
      handleRentalInfo(req, res, form);
      break;
    case "/rental/retrieve_messages":
      handleRentalMessages(req, res, form);
      break;
    case "/rental/refund":
      handleRentalRefund(req, res, form);
      break;
    case "/rental/extend":
      handleRentalExtend(req, res, form);
      break;
    case "/rental/reset":
      handleRentalReset(req, res, form);
      break;
    default:
      sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect request" }, 404);
  }
}

function handlePurchaseSms(req, res, form) {
  const idempotencyKey = req.headers["idempotency-key"];

  // Idempotency-Key handling (mandatory on /purchase/sms)
  if (idempotencyKey) {
    const existing = state.idempotencyKeys.get(idempotencyKey);
    if (existing) {
      if (existing.inProgress) {
        // Concurrent repeat → 409
        sendJson(res, { success: 0, type: "IDEMPOTENCY_IN_PROGRESS", message: "Idempotency key in progress" }, 409);
        return;
      }
      // Replay within 24h → original response + header
      res.writeHead(200, { "Content-Type": "application/json", "Idempotent-Replay": "true" });
      res.end(JSON.stringify(existing.response));
      return;
    }
    // Mark in-progress
    state.idempotencyKeys.set(idempotencyKey, { response: null, createdAt: Date.now(), inProgress: true });
  }

  // Business logic
  const service = form.service;
  const country = form.country;
  const quantity = parseInt(form.quantity ?? "1", 10);
  const maxPrice = form.max_price ? parseFloat(form.max_price) : null;

  // Guard: parseInt("abc") → NaN used to poison state.balance via the
  // deduction below (NaN.toFixed(2) = "NaN" broke getBalance parsing for the
  // container's whole lifetime — DAST hit this via the pre-M-2 NaN-quantity
  // path). Reject garbage orders instead of corrupting shared state.
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    const err = { success: 0, type: "INCORRECT_DATA", message: "Invalid quantity" };
    if (idempotencyKey) state.idempotencyKeys.delete(idempotencyKey); // success:0 does NOT consume key
    sendJson(res, err, 400);
    return;
  }

  if (!service) {
    const err = { success: 0, type: "MISSING_PARAMETER", message: "Missing required parameter: service" };
    if (idempotencyKey) state.idempotencyKeys.delete(idempotencyKey); // success:0 does NOT consume key
    sendJson(res, err, 400);
    return;
  }

  if (state.outOfStock) {
    const err = { success: 0, type: "OUT_OF_STOCK", message: "Out of stock for this service" };
    if (idempotencyKey) state.idempotencyKeys.delete(idempotencyKey);
    sendJson(res, err, 422);
    return;
  }

  if (state.balance <= 0) {
    const err = { success: 0, type: "BALANCE_ERROR", message: "Not enough funds on balance" };
    if (idempotencyKey) state.idempotencyKeys.delete(idempotencyKey);
    sendJson(res, err, 422);
    return;
  }

  // response=v2 → uniform shape { success, orders, failed, message }
  const useV2 = form.response === "v2";
  const costCents = 20; // $0.20 per number
  const orders = [];

  for (let i = 0; i < quantity; i++) {
    const orderId = state.nextOrderId++;
    const phone = `+234800333444${i}`;
    state.orders.set(String(orderId), {
      phone,
      costCents,
      status: 1, // pending
      code: null,
      service,
      country,
    });
    orders.push({
      id: orderId,
      cost: (costCents / 100).toFixed(2),
      cost_in_cents: costCents, // integer — avoid float conversion bugs
      phone_number: phone,
      status: 1,
    });
  }

  // Deduct balance
  state.balance -= (costCents / 100) * quantity;

  const response = {
    success: 1,
    orders,
    failed: [],
    message: "",
  };

  // Store for idempotent replay
  if (idempotencyKey) {
    state.idempotencyKeys.set(idempotencyKey, { response, createdAt: Date.now(), inProgress: false });
  }

  sendJson(res, response);
}

function handleCancel(req, res, form) {
  const orderids = form.orderids ?? form.orderid;
  if (!orderids) {
    sendJson(res, { success: 0, type: "MISSING_PARAMETER", message: "Missing orderids" }, 400);
    return;
  }

  const ids = String(orderids).split(",").map((s) => s.trim());
  const results = [];

  for (const id of ids) {
    const order = state.orders.get(id);
    if (!order) {
      results.push({ orderid: Number(id), success: 0, message: "Incorrect order ID", type: "INVALID_PARAMETER" });
      continue;
    }

    /**
     * CRITICAL TRAP: Both a refunded cancel AND a late cancel on an order that
     * already received its SMS return HTTP 200 with success: 1.
     * Always inspect action.
     */
    if (order.status === 3) {
      // Code already arrived → archived, NO refund
      order.status = 4; // archived
      results.push({ orderid: Number(id), success: 1, action: "archived", message: "Order archived (code already received)" });
    } else {
      // Cancel + refund
      order.status = 6; // refunded
      state.balance += order.costCents / 100;
      results.push({ orderid: Number(id), success: 1, action: "refunded", message: "Order cancelled and refunded" });
    }
  }

  // Single order → single object; multiple → array
  if (results.length === 1) {
    sendJson(res, results[0]);
  } else {
    sendJson(res, results);
  }
}

function handleCheck(req, res, form) {
  const orderid = form.orderid;
  const order = state.orders.get(String(orderid));
  if (!order) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect order ID" }, 400);
    return;
  }

  // statuses: 1 pending, 3 complete, 6 refunded
  const result = { orderid: Number(orderid), status: order.status };
  if (order.status === 3 && order.code) {
    result.code = order.code;
    result.full_sms = `Your verification code is: ${order.code}`;
  }
  sendJson(res, result);
}

function handleActive(req, res) {
  // Batch polling: return all active (pending) orders at once
  const active = [];
  for (const [id, order] of state.orders) {
    if (order.status === 1) {
      active.push({ id: Number(id), status: 1 });
    }
  }
  sendJson(res, active);
}

// ---------------------------------------------------------------------------
// Long-term rental handlers
// ---------------------------------------------------------------------------

function handleRentalCatalog(req, res, form) {
  const type = form.type;
  if (type !== "0" && type !== "1") {
    sendJson(res, { success: 0, type: "MISSING_PARAMETER", message: "Missing required parameter: type (0 or 1)" }, 400);
    return;
  }
  const data = RENTAL_PRODUCTS.filter((p) => p.type === Number(type)).map((p) => ({
    ID: p.id,
    name: p.name,
    region: p.region,
    tag: p.tag,
    pool: p.pool,
    priority: p.priority,
    pricing: { ...p.pricing },
    // Per-product refund metadata (mandatory to persist downstream)
    is_refundable: p.isRefundable,
    refund_within: p.refundWithin,
    refund_min_days: p.refundMinDays,
    // Quirk: JSON strings for single-service products, null otherwise
    single_service: p.singleService ? JSON.stringify(p.singleService) : null,
    single_service_extend: p.singleServiceExtend ? JSON.stringify(p.singleServiceExtend) : null,
  }));
  sendJson(res, { data });
}

function handleRentalServices(req, res, form) {
  let products = RENTAL_PRODUCTS;
  if (form.rental !== undefined) {
    products = products.filter((p) => String(p.id) === String(form.rental));
    if (products.length === 0) {
      sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Unknown rental product" }, 400);
      return;
    }
  }
  const services = [];
  for (const p of products) {
    for (const s of rentalProductServices(p)) {
      if (!services.some((x) => String(x.ID) === String(s.ID))) {
        services.push({ ID: s.ID, name: s.name, pool: s.pool });
      }
    }
  }
  sendJson(res, services);
}

function handleRentalPricing(req, res, form) {
  let products = RENTAL_PRODUCTS;
  if (form.id !== undefined) {
    products = products.filter((p) => String(p.id) === String(form.id));
    if (products.length === 0) {
      sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Unknown rental product" }, 400);
      return;
    }
  }
  const pricing = {};
  const extend = {};
  for (const p of products) {
    Object.assign(pricing, p.pricing);
    Object.assign(extend, p.extend);
  }
  sendJson(res, { pricing, extend });
}

function handleRentalServicePrice(req, res, form) {
  const product = rentalProductById(form.id);
  if (!product) {
    // Documented quirk: HTTP 200 with success: 0 — adapters must check the
    // body, never res.ok alone.
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Unknown rental product" });
    return;
  }
  const days = parseInt(form.days ?? "1", 10);
  const services = rentalProductServices(product);
  if (form.service_id !== undefined && !services.some((s) => String(s.ID) === String(form.service_id))) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Service not available for this rental product" });
    return;
  }
  const price = product.pricing[String(days)] ?? product.pricing["1"];
  if (price === undefined) {
    sendJson(res, { success: 0, type: "PRICE_NOT_FOUND", message: `No price for ${days}-day rental` });
    return;
  }
  sendJson(res, { success: 1, price, days });
}

function handleRentalStock(req, res, form) {
  const product = rentalProductById(form.id);
  if (!product) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Unknown rental product" }, 400);
    return;
  }
  const days = parseInt(form.days ?? "", 10);
  if (!Number.isInteger(days) || days <= 0 || product.pricing[String(days)] === undefined) {
    sendJson(res, { success: 0, type: "PRICE_NOT_FOUND", message: "No pricing for this rental duration" }, 422);
    return;
  }
  // Deterministic stock: base count per product minus active (non-refunded)
  // rentals of the same product + duration.
  const active = [...state.rentals.values()].filter(
    (r) => !r.refunded && String(r.productId) === String(product.id) && r.days === days,
  ).length;
  sendJson(res, { count: Math.max(0, (product.stock ?? 5) - active) });
}

function handlePurchaseRental(req, res, form) {
  const idempotencyKey = req.headers["idempotency-key"];

  // Idempotency-Key is MANDATORY on /purchase/rental
  if (!idempotencyKey) {
    sendJson(res, { success: 0, type: "MISSING_PARAMETER", message: "Missing Idempotency-Key header" }, 400);
    return;
  }

  // Idempotency handling — identical to /purchase/sms:
  // concurrent repeat → 409; replay within 24h → original response + header;
  // success: 0 requests do NOT consume the key.
  const existing = state.idempotencyKeys.get(idempotencyKey);
  if (existing) {
    if (existing.inProgress) {
      sendJson(res, { success: 0, type: "IDEMPOTENCY_IN_PROGRESS", message: "Idempotency key in progress" }, 409);
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json", "Idempotent-Replay": "true" });
    res.end(JSON.stringify(existing.response));
    return;
  }
  state.idempotencyKeys.set(idempotencyKey, { response: null, createdAt: Date.now(), inProgress: true });
  const releaseKey = () => state.idempotencyKeys.delete(idempotencyKey);

  const product = rentalProductById(form.id);
  if (!product) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Unknown rental product" }, 400);
    releaseKey();
    return;
  }

  const days = parseInt(form.days ?? "", 10);
  if (!Number.isInteger(days) || days <= 0 || product.pricing[String(days)] === undefined) {
    sendJson(res, { success: 0, type: "PRICE_NOT_FOUND", message: "No pricing for this rental duration" }, 422);
    releaseKey();
    return;
  }

  const services = rentalProductServices(product);
  if (form.service_id !== undefined && !services.some((s) => String(s.ID) === String(form.service_id))) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Service not available for this rental product" }, 400);
    releaseKey();
    return;
  }

  // Integer cents money math — never float arithmetic on cost.
  const costCents = Math.round(parseFloat(product.pricing[String(days)]) * 100);
  if (Math.round(state.balance * 100) < costCents) {
    sendJson(res, { success: 0, type: "BALANCE_ERROR", message: "Not enough funds on balance" }, 422);
    releaseKey();
    return;
  }

  const nowMs = Date.now();
  const expiresAt = Math.floor(nowMs / 1000) + days * 86400; // expiresAt = now + days
  const code = `RNT${state.nextRentalCode}`;
  const phone = `+2348006${String(state.nextRentalCode).padStart(5, "0")}`;
  state.nextRentalCode++;

  const serviceId = form.service_id ?? (product.singleService ? String(product.singleService.ID) : null);
  const serviceName = serviceId
    ? (services.find((s) => String(s.ID) === String(serviceId))?.name ?? "")
    : "";

  state.rentals.set(code, {
    code,
    productId: String(product.id),
    phone,
    days,
    purchasedAtMs: nowMs,
    expiresAt, // unix seconds
    costCents,
    serviceId,
    serviceName,
    type: product.type,
    resettable: product.resettable,
    isRefundable: product.isRefundable,
    refundWithinHours: product.refundWithin,
    refundMinDays: product.refundMinDays,
    countryName: product.region,
    stateName: form.state ?? "",
    cityName: form.city ?? "",
    zipcode: form.zipcode ?? "",
    refunded: false,
    messages: [],
  });

  // Decrement balance by cost (integer cents → dollars at the boundary)
  state.balance -= costCents / 100;

  state.rentalHistory.push({
    ID: state.nextRentalHistoryId++,
    action: "purchase",
    cost: (costCents / 100).toFixed(2),
    rental: code,
    timestamp: new Date(nowMs).toISOString(),
  });

  const response = {
    success: 1,
    days,
    expiry: expiresAt,
    message: "",
    phonenumber: phone,
    rental_code: code,
    // Mock superset (the live /purchase/rental response may omit cost):
    cost: (costCents / 100).toFixed(2),
    cost_in_cents: costCents,
  };

  // Store for idempotent replay
  state.idempotencyKeys.set(idempotencyKey, { response, createdAt: Date.now(), inProgress: false });

  sendJson(res, response);
}

function rentalRow(r) {
  return {
    country_name: r.countryName,
    expiration_date: r.expiresAt,
    phonenumber: r.phone,
    rental: r.productId,
    rental_code: r.code,
    source: 1,
    state: r.stateName,
    type: r.type,
  };
}

function handleRentalRetrieve(req, res) {
  const nowSec = Math.floor(Date.now() / 1000);
  const active = [];
  for (const r of state.rentals.values()) {
    if (!r.refunded && r.expiresAt > nowSec) {
      active.push(rentalRow(r));
    }
  }
  sendJson(res, active);
}

function handleRentalRetrieveHistory(req, res) {
  // All non-refunded rentals, including expired ones.
  const rows = [];
  for (const r of state.rentals.values()) {
    if (!r.refunded) {
      rows.push(rentalRow(r));
    }
  }
  sendJson(res, rows);
}

function handleRentalInfo(req, res, form) {
  const r = state.rentals.get(String(form.rental_code ?? ""));
  if (!r) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect rental code" }, 400);
    return;
  }
  // Upstream's current refundability: product refundable, not yet refunded,
  // and zero SMS received so far.
  const refundableNow = r.isRefundable === 1 && !r.refunded && r.messages.length === 0;
  sendJson(res, {
    auto_extend: 0, // auto-extend stays OFF by default (docs/05)
    country_name: r.countryName,
    expiration_date: r.expiresAt,
    phonenumber: r.phone,
    price: (r.costCents / 100).toFixed(2),
    refund: refundableNow ? 1 : 0,
    rental: r.productId,
    rental_code: r.code,
    service: r.serviceId ? Number(r.serviceId) : 0,
    service_name: r.serviceName,
    source: 1,
    type: r.type,
  });
}

function handleRentalMessages(req, res, form) {
  // Counter lets tests assert the adapter's client-side 3s throttle:
  // two immediate getRentalMessages calls must produce only ONE fetch here.
  state.rentalMessageFetches++;
  const r = state.rentals.get(String(form.rental_code ?? ""));
  if (!r) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect rental code" }, 400);
    return;
  }
  sendJson(res, {
    messages: r.messages.map((m) => ({
      ID: m.id,
      message: m.message,
      sender: m.sender,
      timestamp: m.timestamp,
    })),
    source: 1,
  });
}

function handleRentalRefund(req, res, form) {
  const r = state.rentals.get(String(form.rental_code ?? ""));
  if (!r) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect rental code" }, 400);
    return;
  }
  if (r.refunded) {
    // HTTP 200 success: 0 — adapters must check the body, not just status.
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Rental already refunded" });
    return;
  }
  if (r.isRefundable !== 1) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Rental product is not refundable" });
    return;
  }
  if (r.messages.length > 0) {
    // user_canceled refunds require ZERO SMS received (docs/05).
    sendJson(res, { success: 0, message: "Rental has received SMS messages" });
    return;
  }
  r.refunded = true;
  // Move balance back (integer cents → dollars at the boundary)
  state.balance += r.costCents / 100;
  state.rentalHistory.push({
    ID: state.nextRentalHistoryId++,
    action: "refund",
    cost: (r.costCents / 100).toFixed(2),
    rental: r.code,
    timestamp: new Date().toISOString(),
  });
  sendJson(res, { success: 1, refund: 1, message: "Rental refunded" });
}

function handleRentalExtend(req, res, form) {
  const r = state.rentals.get(String(form.rental_code ?? ""));
  if (!r) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect rental code" }, 400);
    return;
  }
  if (r.type !== 1) {
    // Only extendable (type 1) rentals can be extended.
    sendJson(res, { success: 0, message: "Rental type does not support extensions" });
    return;
  }
  const days = parseInt(form.days ?? "", 10);
  if (!Number.isInteger(days) || days <= 0) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Invalid days" }, 400);
    return;
  }
  const product = rentalProductById(r.productId);
  const priceUsd = product?.extend?.[String(days)];
  if (priceUsd === undefined) {
    sendJson(res, { success: 0, type: "PRICE_NOT_FOUND", message: "No extend pricing for this duration" }, 422);
    return;
  }
  const costCents = Math.round(parseFloat(priceUsd) * 100);
  if (Math.round(state.balance * 100) < costCents) {
    sendJson(res, { success: 0, type: "BALANCE_ERROR", message: "Not enough funds on balance" }, 422);
    return;
  }
  state.balance -= costCents / 100;
  r.expiresAt += days * 86400; // adds days
  r.costCents += costCents;
  state.rentalHistory.push({
    ID: state.nextRentalHistoryId++,
    action: "extend",
    cost: (costCents / 100).toFixed(2),
    rental: r.code,
    timestamp: new Date().toISOString(),
  });
  sendJson(res, { expiration_date: r.expiresAt, message: "Rental extended" });
}

function handleRentalReset(req, res, form) {
  const r = state.rentals.get(String(form.rental_code ?? ""));
  if (!r) {
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Incorrect rental code" }, 400);
    return;
  }
  if (!r.resettable) {
    // Spec: returns 400 if the rental type does not support resets.
    sendJson(res, { success: 0, type: "INVALID_PARAMETER", message: "Rental type does not support port resets" }, 400);
    return;
  }
  state.rentalHistory.push({
    ID: state.nextRentalHistoryId++,
    action: "reset",
    cost: "0.00",
    rental: r.code,
    timestamp: new Date().toISOString(),
  });
  sendJson(res, { success: 1, message: "Port reset initiated — wait up to 3 minutes for incoming messages" });
}

// Run directly: node server.mjs [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 9103);
  createSmspoolMockServer().listen(port, () => {
    console.log(`[mock-smspool] listening on http://localhost:${port}`);
  });
}
