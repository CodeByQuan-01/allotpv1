import { createServer } from "node:http";

/**
 * Fake HeroSMS — SMS-Activate compatible /stubs/handler_api.php
 *
 * Simulates:
 * - action=getBalance → JSON { balance: "100.00" } (or plain-text NO_BALANCE when drained)
 * - action=getNumberV2 → JSON { order_id, phone_number, price } (or plain-text NO_NUMBERS / NO_BALANCE)
 * - action=getStatusV2 → JSON { status, code?, full_sms? }
 * - action=setStatus (status=8) → cancel (or EARLY_CANCEL_DENIED if code already arrived)
 *
 * Gateway errors can return plain-text strings — the adapter must validate
 * response shape with Zod and never assume 200 OK means JSON.
 *
 * Test control endpoints (not part of the real API):
 * - POST /__mock/set_balance  { balance: "10.00" }
 * - POST /__mock/set_no_numbers { enabled: true|false }
 * - POST /__mock/deliver_code { orderId, code }
 * - GET  /__mock/state
 */

const state = {
  balance: "100.00",
  noNumbers: false,
  orders: new Map(), // orderId -> { phone, price, status, code }
  nextOrderId: 1000,
};

function sendText(res, text, status = 200) {
  res.writeHead(status, { "Content-Type": "text/plain" });
  res.end(text);
}

function sendJson(res, obj, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}

export function createHerosmsMockServer() {
  return createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;

    // --- Test control endpoints ---
    if (path === "/__mock/set_balance" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { balance } = JSON.parse(body || "{}");
        state.balance = balance ?? "100.00";
        sendJson(res, { ok: true, balance: state.balance });
      });
      return;
    }
    if (path === "/__mock/set_no_numbers" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { enabled } = JSON.parse(body || "{}");
        state.noNumbers = Boolean(enabled);
        sendJson(res, { ok: true, noNumbers: state.noNumbers });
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
          order.status = 2; // received
          order.code = code ?? "123456";
        }
        sendJson(res, { ok: true });
      });
      return;
    }
    if (path === "/__mock/state" && req.method === "GET") {
      sendJson(res, {
        balance: state.balance,
        noNumbers: state.noNumbers,
        orders: Object.fromEntries(state.orders),
      });
      return;
    }

    // --- Fake handler_api.php ---
    if (!path.endsWith("/stubs/handler_api.php")) {
      sendText(res, "Not found", 404);
      return;
    }

    const action = url.searchParams.get("action");
    const apiKey = url.searchParams.get("api_key");

    if (!apiKey) {
      // Gateway error: plain-text string, NOT JSON
      sendText(res, "BAD_KEY");
      return;
    }

    switch (action) {
      case "getBalance": {
        if (state.balance === "0.00" || state.noBalance) {
          sendText(res, "NO_BALANCE");
        } else {
          sendJson(res, { balance: state.balance, now: null });
        }
        return;
      }

      case "getNumberV2": {
        const service = url.searchParams.get("service");
        const country = url.searchParams.get("country");

        if (state.noNumbers) {
          sendText(res, "NO_NUMBERS");
          return;
        }
        if (parseFloat(state.balance) <= 0) {
          sendText(res, "NO_BALANCE");
          return;
        }
        if (!country || country === "any") {
          sendText(res, "BAD_COUNTRY");
          return;
        }

        const orderId = String(state.nextOrderId++);
        const price = "0.20";
        state.orders.set(orderId, {
          phone: "+2348000000000",
          price,
          status: 1, // waiting
          code: null,
          service,
        });
        // Deduct balance
        state.balance = (parseFloat(state.balance) - parseFloat(price)).toFixed(2);

        sendJson(res, {
          order_id: Number(orderId),
          phone_number: "+2348000000000",
          num: "+2348000000000",
          price,
        });
        return;
      }

      case "getStatusV2": {
        const orderId = url.searchParams.get("orderId");
        const order = state.orders.get(orderId);
        if (!order) {
          sendText(res, "BAD_ORDERID");
          return;
        }
        const result = { status: order.status, order_id: Number(orderId) };
        if (order.status === 2 && order.code) {
          result.code = order.code;
          result.full_sms = `Your verification code is: ${order.code}`;
        }
        sendJson(res, result);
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
          // Cancel request
          if (order.status === 2) {
            // Code already arrived — cancel denied
            sendText(res, "EARLY_CANCEL_DENIED");
            return;
          }
          order.status = 3; // cancelled/refunded
          // Refund balance
          state.balance = (parseFloat(state.balance) + parseFloat(order.price)).toFixed(2);
          sendJson(res, { cancel_answer: 1 });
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
  const port = Number(process.argv[2] ?? process.env.PORT ?? 9101);
  createHerosmsMockServer().listen(port, () => {
    console.log(`[mock-herosms] listening on http://localhost:${port}/stubs/handler_api.php`);
  });
}
