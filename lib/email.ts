/**
 * lib/email.ts — single sendEmail() abstraction for transactional mail.
 *
 * Backend is selected by env, checked at CALL time (so tests/dev tools can
 * override env after import):
 *   1. RESEND_API_KEY set   → Resend (production; free tier 3k/mo)
 *   2. SMTP_HOST set        → nodemailer SMTP (dev → Mailpit at localhost:1025)
 *   3. neither              → console fallback (last-resort dev convenience)
 *
 * Send failures are logged and swallowed (returns false) so an email-provider
 * outage never 500s an auth flow. Callers can react to the boolean.
 */
import nodemailer from "nodemailer";
import { Resend } from "resend";

export interface EmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!resendClient) resendClient = new Resend(key);
  return resendClient;
}

const DEFAULT_FROM = "AllOTP <onboarding@allotp.local>";

export function emailFrom(): string {
  return process.env.EMAIL_FROM ?? DEFAULT_FROM;
}

export async function sendEmail(input: EmailInput): Promise<boolean> {
  const { to, subject, html, text } = input;
  const from = emailFrom();

  try {
    const resend = getResend();
    if (resend) {
      const { error } = await resend.emails.send({ from, to, subject, html, text });
      if (error) {
        console.error("[email] Resend send failed:", error.message);
        return false;
      }
      console.log(`[email] sent via Resend → ${to} (${subject})`);
      return true;
    }

    if (process.env.SMTP_HOST) {
      const port = Number(process.env.SMTP_PORT ?? 587);
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        // Implicit TLS only on 465; Mailpit (1025) and STARTTLS (587) plaintext.
        secure: port === 465,
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
          : undefined,
      });
      await transport.sendMail({ from, to, subject, html, text });
      console.log(
        `[email] sent via SMTP ${process.env.SMTP_HOST}:${port} → ${to} (${subject})`,
      );
      return true;
    }

    console.log(
      `[email] no backend configured (set RESEND_API_KEY or SMTP_HOST) — skipped: ${subject} → ${to}`,
    );
    return false;
  } catch (e) {
    console.error("[email] send failed:", e instanceof Error ? e.message : e);
    return false;
  }
}