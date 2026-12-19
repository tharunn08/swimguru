// Outgoing email (order confirmations, enquiries, membership updates).
// Configure SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_FROM (Hostinger mail: smtp.hostinger.com, port 465).
// Without SMTP settings, messages are written to the server log instead, so nothing breaks.
const { env } = require('../core');

let transport = null;
function getTransport() {
  if (transport !== null) return transport;
  const host = env('SMTP_HOST');
  if (!host) return (transport = false);
  const nodemailer = require('nodemailer');
  const port = Number(env('SMTP_PORT', '465'));
  transport = nodemailer.createTransport({
    host, port, secure: port === 465,
    auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
  });
  return transport;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Plain branded wrapper so every email looks the same.
function layout(title, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#f4f1ea;font-family:Arial,Helvetica,sans-serif;color:#0d2233">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px">
    <div style="font-weight:700;font-size:20px;letter-spacing:.5px;margin-bottom:18px">SWIM GURU</div>
    <div style="background:#fff;border-radius:6px;padding:24px;border:1px solid #e4ded2">
      <h1 style="font-size:20px;margin:0 0 14px">${esc(title)}</h1>${bodyHtml}</div>
    <p style="font-size:12px;color:#5f6b76;margin-top:16px">You are receiving this because of activity on swimguru.in.</p>
  </div></body></html>`;
}

async function sendMail({ to, subject, html, text, replyTo }) {
  if (!to) return { skipped: true };
  const t = getTransport();
  const from = env('MAIL_FROM', env('SMTP_USER', 'no-reply@swimguru.in'));
  if (!t) { console.log(`[mail:not-configured] to=${to} subject="${subject}"`); return { skipped: true }; }
  try {
    await t.sendMail({ from, to, subject, html: layout(subject, html), text, replyTo });
    return { sent: true };
  } catch (e) {
    console.error('[mail:error]', e.message);
    return { error: e.message };
  }
}

module.exports = { sendMail, esc };
