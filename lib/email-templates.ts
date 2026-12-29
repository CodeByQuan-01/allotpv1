/**
 * lib/email-templates.ts — minimal branded HTML/text templates for
 * transactional email (verification + password reset).
 *
 * Plain template functions on purpose (no React Email dependency yet) —
 * swap for @react-email/components later if the template list grows.
 * Keep styles inline: email clients strip <style> blocks unpredictably.
 */

const BRAND = "AllOTP";

function layout(heading: string, inner: string): string {
  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;">
            <tr>
              <td style="padding:24px 32px 0;">
                <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#0f172a;">${BRAND}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 0;">
                <h1 style="margin:0;font-size:20px;font-weight:600;color:#0f172a;">${heading}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 32px 28px;">
                ${inner}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
                  This email was sent by ${BRAND}. If you were not expecting it, you can safely ignore it.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function button(url: string, label: string): string {
  return `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">${label}</p>
                <p style="margin:0 0 16px;">
                  <a href="${url}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 20px;border-radius:8px;">Continue</a>
                </p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;">
                  Or copy this link into your browser:<br />
                  <a href="${url}" style="color:#64748b;word-break:break-all;">${url}</a>
                </p>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function verificationTemplate(url: string): RenderedEmail {
  const subject = `Verify your ${BRAND} email`;
  const html = layout(
    "Verify your email",
    button(url, `Welcome to ${BRAND}. Confirm your email address to activate your wallet and start ordering.`),
  );
  const text = `Welcome to ${BRAND}. Confirm your email address to activate your wallet and start ordering:\n\n${url}\n\nIf you were not expecting this, you can safely ignore it.`;
  return { subject, html, text };
}

export function passwordResetTemplate(url: string): RenderedEmail {
  const subject = `Reset your ${BRAND} password`;
  const html = layout(
    "Reset your password",
    button(url, "We received a request to reset your password. This link expires shortly — if you didn't request it, no action is needed."),
  );
  const text = `We received a request to reset your ${BRAND} password:\n\n${url}\n\nIf you didn't request this, no action is needed.`;
  return { subject, html, text };
}