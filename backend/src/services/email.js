const nodemailer = require('nodemailer');

// "Breakout Rooms IBA <rooms@example.com>" -> { name, email }
function parseFrom(value) {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(value || '');
  return match ? { name: match[1] || undefined, email: match[2] } : { email: (value || '').trim() };
}

// Brevo's HTTPS API. Use this where the host blocks outbound SMTP ports (Render free, Railway Hobby).
async function sendWithBrevo(to, subject, text) {
  const { BREVO_API_KEY, MAIL_FROM } = process.env;
  if (!BREVO_API_KEY || !MAIL_FROM) throw new Error('Missing BREVO_API_KEY or MAIL_FROM');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ sender: parseFrom(MAIL_FROM), to: [{ email: to }], subject, textContent: text }),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    const err = new Error(`Brevo responded ${res.status}: ${detail}`);
    err.code = `BREVO_${res.status}`;
    throw err;
  }
}

async function sendMail(to, subject, text) {
  const mode = process.env.EMAIL_MODE || 'console';
  if (mode === 'console') {
    if (process.env.NODE_ENV === 'production') throw new Error('Cannot use console email mode in production');
    console.log(`[DEV EMAIL ONLY] To ${to}: ${subject}\n${text}`);
    return;
  }
  if (mode === 'brevo') return sendWithBrevo(to, subject, text);
  if (mode !== 'smtp') throw new Error(`Unsupported EMAIL_MODE: ${mode}`);
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  if (![SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM].every(Boolean)) throw new Error('Missing SMTP environment variables');
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
  await transport.sendMail({ from: MAIL_FROM, to, subject, text });
}

async function sendVerificationCode(to, code) {
  const mode = process.env.EMAIL_MODE || 'console';
  if (mode === 'console' && process.env.NODE_ENV !== 'production') {
    console.log(`[DEV EMAIL ONLY] Verification code for ${to}: ${code} (expires in 15 minutes)`);
    return;
  }
  await sendMail(
    to,
    'Breakout Rooms IBA - verify your email',
    `Your verification code is ${code}. It expires in 15 minutes. If you did not request this, ignore this message.`
  );
}

const BOOKING_SUBJECTS = {
  BOOKING_SUBMITTED: 'Booking request received',
  BOOKING_APPROVED: 'Booking approved',
  BOOKING_REJECTED: 'Booking request rejected',
  BOOKING_CANCELLED: 'Booking cancelled',
  BOOKING_REMINDER: 'Booking reminder'
};

// D4 12.4: called after the database change commits. details = { message }
async function sendBookingEmail(to, type, details) {
  await sendMail(to, `Breakout Rooms IBA - ${BOOKING_SUBJECTS[type] || 'Booking update'}`, details.message);
}

module.exports = { sendVerificationCode, sendBookingEmail, sendMail, parseFrom };
