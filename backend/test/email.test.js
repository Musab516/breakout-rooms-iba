const test = require('node:test');
const assert = require('node:assert/strict');
const email = require('../src/services/email');
const { validateSecrets } = require('../src/config/env');

const SECRET_A = 'a'.repeat(40);
const SECRET_B = 'b'.repeat(40);

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); } finally { for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}

test('parseFrom handles "Name <email>" and a bare address', () => {
  assert.deepEqual(email.parseFrom('Breakout Rooms IBA <rooms@example.com>'), { name: 'Breakout Rooms IBA', email: 'rooms@example.com' });
  assert.deepEqual(email.parseFrom('rooms@example.com'), { email: 'rooms@example.com' });
});

test('brevo mode posts to the Brevo API with the key, sender and plain text', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { calls.push({ url, init }); return new Response('{"messageId":"x"}', { status: 201 }); });
  await withEnv({ EMAIL_MODE: 'brevo', BREVO_API_KEY: 'key-123', MAIL_FROM: 'Breakout Rooms IBA <rooms@example.com>' }, () =>
    email.sendMail('a@khi.iba.edu.pk', 'Hello', 'Body text'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].init.headers['api-key'], 'key-123');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    sender: { name: 'Breakout Rooms IBA', email: 'rooms@example.com' },
    to: [{ email: 'a@khi.iba.edu.pk' }], subject: 'Hello', textContent: 'Body text'
  });
});

test('brevo errors are thrown with the status so callers return 503 and log it', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"message":"sender not verified"}', { status: 400 }));
  await withEnv({ EMAIL_MODE: 'brevo', BREVO_API_KEY: 'k', MAIL_FROM: 'x@example.com' }, async () => {
    await assert.rejects(email.sendMail('a@khi.iba.edu.pk', 's', 't'), err => err.code === 'BREVO_400' && /sender not verified/.test(err.message));
  });
});

test('production refuses console email and missing provider settings', () => {
  const base = { NODE_ENV: 'production', JWT_SECRET: SECRET_A, OTP_PEPPER: SECRET_B, FRONTEND_URL: 'https://app.example.com' };
  withEnv({ ...base, EMAIL_MODE: 'console' }, () => assert.throws(validateSecrets, /EMAIL_MODE must be smtp or brevo/));
  withEnv({ ...base, EMAIL_MODE: 'brevo', BREVO_API_KEY: undefined, MAIL_FROM: 'x@example.com' }, () => assert.throws(validateSecrets, /Missing BREVO_API_KEY/));
  withEnv({ ...base, EMAIL_MODE: 'brevo', BREVO_API_KEY: 'k', MAIL_FROM: 'x@example.com', FRONTEND_URL: undefined }, () => assert.throws(validateSecrets, /FRONTEND_URL/));
  withEnv({ ...base, EMAIL_MODE: 'brevo', BREVO_API_KEY: 'k', MAIL_FROM: 'x@example.com' }, () => assert.doesNotThrow(validateSecrets));
});
