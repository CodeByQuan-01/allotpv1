import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import net from "node:net";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";
import { fetchWithTimeout, ProviderError } from "../otp/types";

/**
 * P2-7 regression: fetchWithTimeout must cover the FULL response
 * consumption, not just the headers.
 *
 * Pre-fix the abort timer was cleared once HEADERS arrived, so a server that
 * sent headers and then stalled the body hung the caller forever (and pinned
 * a worker tick). The stalled-body test below is the direct regression.
 *
 * The synthesized Response must also strip content-encoding / content-length:
 * the buffered text is already decoded, and keeping those headers breaks
 * downstream .json()/.text() handling.
 */

let server: http.Server;
let baseUrl = "";
const sockets = new Set<net.Socket>();

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/ok") {
      // No explicit content-length — Node sets it; the synthesized Response
      // must strip it anyway (P2-7).
      res.writeHead(200, {
        "content-type": "application/json",
        "x-custom": "kept",
      });
      res.end('{"ok":true,"n":42}');
    } else if (url === "/gzip") {
      const body = zlib.gzipSync(Buffer.from('{"ok":true,"gz":1}'));
      res.writeHead(200, {
        "content-type": "application/json",
        "content-encoding": "gzip",
      });
      res.end(body);
    } else if (url === "/error") {
      res.writeHead(500, { "content-type": "application/json" });
      res.end('{"success":0,"message":"boom"}');
    } else if (url === "/stall") {
      // Headers first, then a partial body, then NOTHING — the classic
      // stall-after-headers. The client's abort must break this read.
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"partial":');
      // Intentionally never res.end().
    } else {
      res.writeHead(404);
      res.end("not found");
    }
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  // Destroy any lingering (stalled) connections so the suite can exit.
  for (const s of sockets) s.destroy();
  await new Promise<void>((r) => server.close(() => r()));
});

describe("fetchWithTimeout (P2-7: full-consumption timeout)", () => {
  it("throws ProviderError 'timeout' when the server stalls the body after headers", async () => {
    const timeoutMs = 300;
    const started = Date.now();
    const outcome = await fetchWithTimeout(`${baseUrl}/stall`, {}, timeoutMs).then(
      () => null,
      (e: unknown) => e,
    );
    const elapsed = Date.now() - started;

    expect(outcome).toBeInstanceOf(ProviderError);
    expect((outcome as ProviderError).type).toBe("timeout");
    // Bounded: rejects around the timeout — pre-fix this hung forever.
    expect(elapsed).toBeGreaterThanOrEqual(timeoutMs - 50);
    expect(elapsed).toBeLessThan(timeoutMs + 3_000);
  });

  it("buffers the body: .json()/.ok/.status and custom headers preserved", async () => {
    const res = await fetchWithTimeout(`${baseUrl}/ok`);
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-custom")).toBe("kept");
    // content-length stripped: the synthesized body length may differ from
    // the wire length (P2-7 — stale lengths break downstream readers).
    expect(res.headers.get("content-length")).toBeNull();
    await expect(res.json()).resolves.toEqual({ ok: true, n: 42 });
  });

  it("decodes gzip bodies and strips content-encoding so .json() works", async () => {
    const res = await fetchWithTimeout(`${baseUrl}/gzip`);
    // The buffered text is DECODED — keeping content-encoding: gzip here
    // would make downstream .json() try to gunzip plain text and fail.
    expect(res.headers.get("content-encoding")).toBeNull();
    await expect(res.json()).resolves.toEqual({ ok: true, gz: 1 });
  });

  it("preserves 5xx status + body for caller-side server_error classification", async () => {
    const res = await fetchWithTimeout(`${baseUrl}/error`);
    expect(res.status).toBe(500);
    expect(res.ok).toBe(false);
    await expect(res.text()).resolves.toBe('{"success":0,"message":"boom"}');
  });
});