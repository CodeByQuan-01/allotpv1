/**
 * test-email.ts — dev tool: sends one test email through whatever backend
 * lib/email.ts selects (Resend / SMTP / console), then — in SMTP mode —
 * verifies delivery through the Mailpit API (http://localhost:8025).
 *
 * Usage (from repo root):
 *   pnpm test:email
 *   TEST_EMAIL_TO=you@example.com pnpm test:email
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- Load .env.local from the repo root (same pattern as verify-live.ts) ---
const envPath = resolve(__dirname, "../.env.local");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
} else {
  console.warn(`No .env.local found at ${envPath} — using process env only.`);
}

// Static imports are safe: lib/email.ts reads env lazily (at call time),
// so the .env.local loading above still applies to every send.
import { sendEmail } from "../lib/email";
import { verificationTemplate } from "../lib/email-templates";

async function checkMailpit(to: string): Promise<void> {
  const url = "http://localhost:8025/api/v1/messages?limit=10";
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const res = await fetch(url);
      const data = (await res.json()) as {
        total?: number;
        messages?: { Subject?: string }[];
      };
      if ((data.total ?? 0) > 0) {
        const latest = data.messages?.[0];
        console.log(
          `✓ Mailpit received it — ${data.total} message(s) in inbox; latest: "${latest?.Subject ?? "?"}"`,
        );
        console.log(`  Read it at http://localhost:8025`);
        return;
      }
    } catch {
      // Mailpit not reachable yet — keep retrying.
    }
  }
  console.log("✗ Mailpit inbox still empty after 5s — check SMTP settings.");
}

async function main() {
  const to = process.env.TEST_EMAIL_TO ?? "dev-test@allotp.local";
  console.log(`\nEmail backend: ${
    process.env.RESEND_API_KEY
      ? "Resend"
      : process.env.SMTP_HOST
        ? `SMTP ${process.env.SMTP_HOST}:${process.env.SMTP_PORT ?? "587"}`
        : "console (none configured)"
  }`);

  const t = verificationTemplate("http://localhost:3000/api/auth/test-link");
  const ok = await sendEmail({
    to,
    subject: `[test] ${t.subject}`,
    html: t.html,
    text: t.text,
  });
  console.log(ok ? "✓ sendEmail() returned true" : "✗ sendEmail() returned false");

  const smtpPort = Number(process.env.SMTP_PORT ?? 587);
  if (!process.env.RESEND_API_KEY && process.env.SMTP_HOST && smtpPort < 2000) {
    await checkMailpit(to);
  }
  console.log("");
}

main();