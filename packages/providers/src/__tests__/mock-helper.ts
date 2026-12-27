import type { Server } from "node:http";
import { createHerosmsMockServer } from "../../../../mocks/herosms/server.mjs";
import { createTigersmsMockServer } from "../../../../mocks/tigersms/server.mjs";
import { createSmspoolMockServer } from "../../../../mocks/smspool/server.mjs";

export interface MockServer {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

/**
 * Start a mock server on an ephemeral port (port 0 → OS assigns).
 * Returns the assigned port and a close function.
 */
export async function startMock(
  createServer: () => Server,
): Promise<MockServer> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    server,
    port,
    url: `http://localhost:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export async function startHerosmsMock(): Promise<MockServer> {
  return startMock(createHerosmsMockServer as any);
}

export async function startTigersmsMock(): Promise<MockServer> {
  return startMock(createTigersmsMockServer as any);
}

export async function startSmspoolMock(): Promise<MockServer> {
  return startMock(createSmspoolMockServer as any);
}

/** Set the mock URL env var for an adapter. */
export function setMockUrl(envVar: string, url: string): void {
  process.env[envVar] = url;
}

/** Set the mock URL env var, returning the previous value for restore. */
export function withMockUrl(envVar: string, url: string): () => void {
  const prev = process.env[envVar];
  process.env[envVar] = url;
  return () => {
    if (prev === undefined) delete process.env[envVar];
    else process.env[envVar] = prev;
  };
}
