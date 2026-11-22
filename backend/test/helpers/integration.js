const test = require('node:test');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const DB = process.env.TEST_DATABASE_URL;
const skip = DB ? false : 'TEST_DATABASE_URL not set (use a disposable database, never the shared Supabase one)';

function useIntegrationServer() {
  const ctx = { skip, sent: [], emailShouldFail: false };

  test.before(async () => {
    if (skip) return;
    process.env.DATABASE_URL = DB;
    process.env.OTP_PEPPER = 'test_only_pepper_value_that_is_long_enough_123456';
    process.env.JWT_SECRET = 'test_only_jwt_secret_value_that_is_long_enough_1234';
    process.env.EMAIL_MODE = 'console';
    const email = require('../../src/services/email');
    email.sendVerificationCode = async (to, code) => {
      if (ctx.emailShouldFail) throw new Error('mock mail failure');
      ctx.sent.push({ to, code });
    };
    ctx.pool = require('../../src/config/db').pool;
    const app = require('../../src/app');
    await new Promise(r => { ctx.server = app.listen(0, r); });
    ctx.base = `http://127.0.0.1:${ctx.server.address().port}/api/v1`;
  });

  test.after(async () => {
    if (skip) return;
    ctx.server.close();
    await ctx.pool.end();
  });

  test.beforeEach(async () => {
    if (skip) return;
    ctx.sent = [];
    ctx.emailShouldFail = false;
    await ctx.pool.query('TRUNCATE users, email_verification_codes CASCADE');
  });

  ctx.request = async (method, path, { body, token, headers = {} } = {}) => {
    const h = { ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    const r = await fetch(`${ctx.base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, headers: r.headers, body: await r.json() };
  };

  ctx.createUser = async ({ role = 'Student', name = 'Test User', email, erp, password = 'Str0ngPass1', verified = true } = {}) => {
    const id = `${role === 'Admin' ? 'adm' : 'usr'}_${randomUUID()}`;
    await ctx.pool.query(
      `INSERT INTO users (id, name, email, erp, password_hash, role, email_verified) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, name, email, role === 'Admin' ? null : erp, await bcrypt.hash(password, 4), role, verified]
    );
    return { id, name, email, erp, password, role };
  };

  ctx.login = async (email, password = 'Str0ngPass1') => (await ctx.request('POST', '/login', { body: { email, password } })).body.data?.token;

  return ctx;
}

module.exports = { useIntegrationServer };
