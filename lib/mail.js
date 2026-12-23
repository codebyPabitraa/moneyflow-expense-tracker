/* Email helper for MoneyFlow OTP delivery.
 * Uses Resend HTTP API (https://resend.com) — zero extra npm packages.
 * Set RESEND_API_KEY and optionally MAIL_FROM in .env / Vercel env vars.
 */
async function sendOtpEmail({ to, code, purpose }) {
  const apiKey = process.env.RESEND_API_KEY || '';
  const from = process.env.MAIL_FROM || 'MoneyFlow <onboarding@resend.dev>';
  const subject = purpose === 'reset'
    ? 'MoneyFlow — Password Reset OTP'
    : 'MoneyFlow — Email Verification OTP';
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:460px;margin:auto;padding:24px;border-radius:14px;border:1px solid #e2e8f0;">
      <h2 style="color:#4f46e5;margin:0 0 8px;">MoneyFlow</h2>
      <p style="color:#334155;font-size:15px;">Your one-time verification code is:</p>
      <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#0f172a;background:#f1f5f9;padding:16px;text-align:center;border-radius:10px;margin:16px 0;">
        ${code}
      </div>
      <p style="color:#64748b;font-size:13px;">This code expires in <strong>10 minutes</strong>. If you did not request it, you can safely ignore this email.</p>
    </div>`;

  if (!apiKey) {
    console.log(`[OTP DEV] ${purpose} code for ${to}: ${code} (set RESEND_API_KEY to send real emails)`);
    return { sent: false, configured: false };
  }

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from, to: [to], subject, html })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    console.error('Resend email failed:', resp.status, errText);
    return { sent: false, configured: true, error: 'Failed to send email' };
  }
  return { sent: true, configured: true };
}

module.exports = { sendOtpEmail };
