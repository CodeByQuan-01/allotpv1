import { createServer } from "node:http";

/**
 * Fake Tiger SMS — /stubs/handler_api.php, V1 plain-text tokens.
 *
 * Simulates the SMS-Activate V1 plain-text protocol (NEVER JSON):
 * - action=getNumber → "ACCESS_NUMBER:<id>:<phone>" | "NO_NUMBERS" | "NO_BALANCE" | "BAD_COUNTRY"
 * - action=getStatus → "STATUS_WAIT_CODE" | "STATUS_OK:<code>" | "STATUS_CANCEL:<code>" | "STATUS_REJECTED"
 * - action=setStatus (status=8) → "CANCEL_ANSWER:1" | "EARLY_CANCEL_DENIED"
 * - action=getBalance → plain-text "100.00" | "NO_BALANCE"
 *
 * Quirk: Always send a numeric country code (country=any returns BAD_COUNTRY).
 *
 * Test control endpoints:
 * - POST /__mock/set_balance  { balance: "10.00" }
 * - POST /__mock/set_no_numbers { enabled: true|false }
 * - POST /__mock/deliver_code { orderId, code }
 * - GET  /__mock/state
 */

const state = {
  balance: 100.0,
  noNumbers: false,
  orders: new Map(), // orderId -> { phone, price, status, code }
  nextOrderId: 2000,
};

function sendText(res, text, status = 200) {
  res.writeHead(status, { "Content-Type": "text/plain" });
  res.end(text);
}

export function createTigersmsMockServer() {
  return createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;

    // --- Test control endpoints ---
    if (path === "/__mock/set_balance" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { balance } = JSON.parse(body || "{}");
        state.balance = parseFloat(balance ?? "100.00");
        sendText(res, "ok");
      });
      return;
    }
    if (path === "/__mock/set_no_numbers" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { enabled } = JSON.parse(body || "{}");
        state.noNumbers = Boolean(enabled);
        sendText(res, "ok");
      });
      return;
    }
    if (path === "/__mock/deliver_code" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { orderId, code } = JSON.parse(body || "{}");
        const order = state.orders.get(String(orderId));
        if (order) {
          order.status = 2;
          order.code = code ?? "654321";
        }
        sendText(res, "ok");
      });
      return;
    }
    if (path === "/__mock/state" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ balance: state.balance, noNumbers: state.noNumbers, orders: Object.fromEntries(state.orders) }));
      return;
    }

    // --- Fake handler_api.php (V1 plain-text protocol) ---
    if (!path.endsWith("/stubs/handler_api.php")) {
      sendText(res, "Not found", 404);
      return;
    }

    const action = url.searchParams.get("action");
    const apiKey = url.searchParams.get("api_key");

    if (!apiKey) {
      sendText(res, "BAD_KEY");
      return;
    }

    switch (action) {
      case "getBalance": {
        if (state.balance <= 0) {
          sendText(res, "NO_BALANCE");
        } else {
          sendText(res, state.balance.toFixed(2));
        }
        return;
      }

      case "getNumber": {
        const service = url.searchParams.get("service");
        const country = url.searchParams.get("country");
        const maxPrice = url.searchParams.get("maxPrice");

        if (state.noNumbers) {
          sendText(res, "NO_NUMBERS");
          return;
        }
        if (state.balance <= 0) {
          sendText(res, "NO_BALANCE");
          return;
        }
        // Always send a numeric country code (country=any returns BAD_COUNTRY)
        if (!country || country === "any" || isNaN(Number(country))) {
          sendText(res, "BAD_COUNTRY");
          return;
        }

        const orderId = String(state.nextOrderId++);
        const price = maxPrice ? parseFloat(maxPrice) : 0.20;
        state.orders.set(orderId, {
          phone: "+2348001112222",
          price,
          status: 1, // waiting
          code: null,
          service,
        });
        state.balance -= price;

        // V1 plain-text success token
        sendText(res, `ACCESS_NUMBER:${orderId}:+2348001112222`);
        return;
      }

      case "getStatus": {
        const orderId = url.searchParams.get("orderId");
        const order = state.orders.get(orderId);
        if (!order) {
          sendText(res, "BAD_ORDERID");
          return;
        }
        // V1 plain-text status tokens
        switch (order.status) {
          case 1:
            sendText(res, "STATUS_WAIT_CODE");
            break;
          case 2:
            sendText(res, `STATUS_OK:${order.code}`);
            break;
          case 3:
            sendText(res, `STATUS_CANCEL:${order.code ?? ""}`);
            break;
          default:
            sendText(res, "STATUS_REJECTED");
        }
        return;
      }

      case "setStatus": {
        const orderId = url.searchParams.get("orderId");
        const status = url.searchParams.get("status");
        const order = state.orders.get(orderId);

        if (!order) {
          sendText(res, "BAD_ORDERID");
          return;
        }
        if (status === "8") {
          if (order.status === 2) {
            // Code already arrived — cancel denied
            sendText(res, "EARLY_CANCEL_DENIED");
            return;
          }
          order.status = 3;
          state.balance += order.price;
          sendText(res, "CANCEL_ANSWER:1");
          return;
        }
        sendText(res, "BAD_STATUS");
        return;
      }

      default:
        sendText(res, "BAD_ACTION");
    }
  });
}

// Run directly: node server.mjs [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 9102);
  createTigersmsMockServer().listen(port, () => {
    console.log(`[mock-tigersms] listening on http://localhost:${port}/stubs/handler_api.php`);
  });
}
