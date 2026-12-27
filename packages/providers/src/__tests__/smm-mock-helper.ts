import type { Server } from "node:http";
import { createSmmMockServer } from "../../../../mocks/smm-v2/server.mjs";

export interface MockServer {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

/** Start the SMM v2 mock on an ephemeral port. */
export async function startSmmMock(): Promise<MockServer> {
  const server = createSmmMockServer();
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

/** Set a mock URL env var, returning the previous value for restore. */
export function withMockUrl(envVar: string, url: string): () => void {
  const prev = process.env[envVar];
  process.env[envVar] = url;
  return () => {
    if (prev === undefined) delete process.env[envVar];
    else process.env[envVar] = prev;
  };
}
