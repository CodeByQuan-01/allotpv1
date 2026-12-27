import { createServer } from "node:http";

/**
 * Fake SMM Panel v2 — mirrors JAP & MoreThanPanel messy shapes.
 *
 * Single POST /api/v2 (application/x-www-form-urlencoded) with key + action.
 * Simulates the documented quirks:
 * - HTTP 200 errors: { error: "..." } (not just 4xx)
 * - 5-decimal USD strings: "100.84292"
 * - Mixed Zod types: service=number, rate/min/max=strings, refill/cancel=booleans;
 *   status start_count/remains/charge=strings; refill single="1" string vs multi=1 number
 * - 100-ID batches: status returns OBJECT keyed by string order ID;
 *   refill/cancel return ARRAYS with inline per-item { error }
 * - American "Canceled" (single l)
 *
 * Test control endpoints:
 * - POST /__mock/set_balance { balance: "100.84292" }
 * - POST /__mock/set_status { orderId, status, remains }
 * - POST /__mock/set_error { orderId, error }
 * - GET  /__mock/state
 */

const state = {
  balance: "100.84292",
  orders: new Map(), // orderId -> { status, startCount, remains, charge, service, quantity }
  nextOrderId: 500,
  errors: new Map(), // orderId -> error message
};

function sendJson(res, obj, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}

function parseForm(body) {
  return Object.fromEntries(new URLSearchParams(body).entries());
}

export function createSmmMockServer() {
  return createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");

    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => route(req, res, url, body));
  });
}

function route(req, res, url, body) {
  // Test control endpoints
  if (url.pathname === "/__mock/set_balance" && req.method === "POST") {
    const { balance } = JSON.parse(body || "{}");
    state.balance = balance ?? "100.84292";
    sendJson(res, { ok: true });
    return;
  }
  if (url.pathname === "/__mock/set_status" && req.method === "POST") {
    const { orderId, status, remains } = JSON.parse(body || "{}");
    const order = state.orders.get(String(orderId));
    if (order) {
      order.status = status ?? "Completed";
      if (remains !== undefined) order.remains = String(remains);
    }
    sendJson(res, { ok: true });
    return;
  }
  if (url.pathname === "/__mock/set_error" && req.method === "POST") {
    const { orderId, error } = JSON.parse(body || "{}");
    state.errors.set(String(orderId), error ?? "Incorrect order ID");
    sendJson(res, { ok: true });
    return;
  }
  if (url.pathname === "/__mock/state" && req.method === "GET") {
    sendJson(res, { balance: state.balance, orders: Object.fromEntries(state.orders) });
    return;
  }

  // The v2 endpoint
  if (url.pathname !== "/api/v2") {
    sendJson(res, { error: "Incorrect request" }, 404);
    return;
  }

  const form = parseForm(body);
  const { key, action } = form;

  if (!key) {
    // 401: Invalid API key
    sendJson(res, { error: "Invalid API key" }, 401);
    return;
  }

  switch (action) {
    case "services":
      handleServices(res);
      break;
    case "add":
      handleAdd(res, form);
      break;
    case "status":
      handleStatus(res, form);
      break;
    case "cancel":
      handleCancel(res, form);
      break;
    case "refill":
      handleRefill(res, form);
      break;
    case "refill_status":
      handleRefillStatus(res, form);
      break;
    case "balance":
      sendJson(res, { balance: state.balance, currency: "USD" });
      break;
    default:
      // 404: Incorrect request (missing/unknown action)
      sendJson(res, { error: "Incorrect request" }, 404);
  }
}

function handleServices(res) {
  // Mixed types: service=NUMBER, rate/min/max=STRINGS, refill/cancel=booleans
  sendJson(res, [
    {
      service: 101,
      rate: "0.90",
      min: "100",
      max: "100000",
      refill: true,
      cancel: true,
      type: "Default",
      category: "Followers",
      name: "Instagram Followers",
    },
    {
      service: 102,
      rate: "8",
      min: "50",
      max: "50000",
      refill: false,
      cancel: false,
      type: "Default",
      category: "Likes",
      name: "Instagram Likes",
    },
    {
      service: 201,
      rate: "1.50",
      min: "100",
      max: "200000",
      refill: true,
      cancel: true,
      type: "Default",
      category: "Followers",
      name: "TikTok Followers",
    },
    // A non-Default service that v1 should filter out
    {
      service: 999,
      rate: "5.00",
      min: "10",
      max: "1000",
      refill: false,
      cancel: false,
      type: "Package",
      category: "Packages",
      name: "SEO Package",
    },
  ]);
}

function handleAdd(res, form) {
  const service = Number(form.service);
  const quantity = Number(form.quantity);
  const link = form.link;

  if (!service) {
    // 200 with error: Incorrect request (missing required param)
    sendJson(res, { error: "Incorrect request" });
    return;
  }
  if (!quantity || quantity < 100) {
    sendJson(res, { error: "Quantity less than minimal 100" });
    return;
  }
  if (quantity > 100000) {
    sendJson(res, { error: "Quantity more than maximum 100000" });
    return;
  }

  // Check injected error
  const orderId = state.nextOrderId++;
  const injectedError = state.errors.get(String(orderId));
  if (injectedError) {
    sendJson(res, { error: injectedError });
    return;
  }

  state.orders.set(String(orderId), {
    status: "Pending",
    startCount: "0",
    remains: String(quantity),
    charge: "0.09000",
    service,
    quantity,
    link,
  });

  sendJson(res, { order: orderId });
}

function handleStatus(res, form) {
  // Batch: orders=ID1,ID2,... → OBJECT keyed by string order ID (NOT array)
  if (form.orders) {
    const ids = String(form.orders).split(",").map((s) => s.trim()).slice(0, 100);
    const result = {};
    for (const id of ids) {
      const order = state.orders.get(id);
      if (!order) {
        result[id] = { error: "Incorrect order ID" };
        continue;
      }
      // start_count, remains, charge are STRINGS
      result[id] = {
        status: order.status,
        start_count: order.startCount,
        remains: order.remains,
        charge: order.charge,
      };
    }
    sendJson(res, result);
    return;
  }

  // Single: order=<id> → { status, start_count, remains, charge } (strings)
  const orderId = form.order;
  const order = state.orders.get(String(orderId));
  if (!order) {
    sendJson(res, { error: "Incorrect order ID" });
    return;
  }
  sendJson(res, {
    order: Number(orderId),
    status: order.status,
    start_count: order.startCount,
    remains: order.remains,
    charge: order.charge,
  });
}

function handleCancel(res, form) {
  // Plural orders= ONLY (up to 100 IDs). Returns ARRAY with inline per-item { error }.
  // cancel: 1 = request ACCEPTED, not refunded.
  if (!form.orders) {
    sendJson(res, { error: "Incorrect request" });
    return;
  }
  const ids = String(form.orders).split(",").map((s) => s.trim()).slice(0, 100);
  const results = [];
  for (const id of ids) {
    const order = state.orders.get(id);
    if (!order) {
      results.push({ order: Number(id), error: "Incorrect order ID" });
      continue;
    }
    // Mark as Canceled (American spelling, single l)
    order.status = "Canceled";
    results.push({ order: Number(id), cancel: 1 });
  }
  sendJson(res, results);
}

function handleRefill(res, form) {
  // Batch: orders= → ARRAY with per-item refill:number or refill:{error}
  if (!form.orders) {
    // Single: order= → { refill: "1" } (STRING)
    const order = state.orders.get(String(form.order));
    if (!order) {
      sendJson(res, { error: "Incorrect order ID" });
      return;
    }
    sendJson(res, { refill: "1" }); // string for single
    return;
  }
  const ids = String(form.orders).split(",").map((s) => s.trim()).slice(0, 100);
  const results = [];
  for (const id of ids) {
    const order = state.orders.get(id);
    if (!order) {
      results.push({ order: Number(id), refill: { error: "Incorrect order ID" } });
      continue;
    }
    results.push({ order: Number(id), refill: 1 }); // number for batch
  }
  sendJson(res, results);
}

function handleRefillStatus(res, form) {
  // refills= → array of refill statuses
  const ids = String(form.refills ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const results = ids.map((id) => ({ refill: Number(id), status: "Pending" }));
  sendJson(res, results);
}

// Run directly: node server.mjs [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 9104);
  createSmmMockServer().listen(port, () => {
    console.log(`[mock-smv2] listening on http://localhost:${port}/api/v2`);
  });
}
