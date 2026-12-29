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
 * Test control endpoints:
 * - POST /__mock/set_balance { balance: "10.00" }
 * - POST /__mock/set_out_of_stock { enabled: true|false }
 * - POST /__mock/deliver_code { orderId, code }
 * - GET  /__mock/state
 */

const state = {
  balance: 50.0,
  outOfStock: false,
  orders: new Map(), // orderId -> { phone, costCents, status, code }
  nextOrderId: 3000,
  idempotencyKeys: new Map(), // key -> { response, createdAt, inProgress }
};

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
  if (path === "/__mock/state" && req.method === "GET") {
    sendJson(res, { balance: state.balance, outOfStock: state.outOfStock, orders: Object.fromEntries(state.orders) });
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

// Run directly: node server.mjs [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 9103);
  createSmspoolMockServer().listen(port, () => {
    console.log(`[mock-smspool] listening on http://localhost:${port}`);
  });
}
