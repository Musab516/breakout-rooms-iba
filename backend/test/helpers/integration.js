const test = require('node:test');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { assertSafeTestDatabase } = require('./databaseSafety');

const DB = process.env.TEST_DATABASE_URL;
assertSafeTestDatabase(DB);
const skip = DB ? false : 'TEST_DATABASE_URL not set (use a disposable database, never the shared Supabase one)';

const TABLES = 'users, email_verification_codes, rooms, room_blocks, room_changes, bookings, booking_events, notifications, booking_reminders';

function useIntegrationServer({ rateLimit } = {}) {
  const ctx = { skip, sent: [], bookingEmails: [], emailShouldFail: false };

  test.before(async () => {
    if (skip) return;
    process.env.DATABASE_URL = DB;
    process.env.OTP_PEPPER = 'test_only_pepper_value_that_is_long_enough_123456';
    process.env.JWT_SECRET = 'test_only_jwt_secret_value_that_is_long_enough_1234';
    process.env.EMAIL_MODE = 'console';
    process.env.RATE_LIMIT_PER_MINUTE = String(rateLimit || 100000);
    const email = require('../../src/services/email');
    email.sendVerificationCode = async (to, code) => {
      if (ctx.emailShouldFail) throw new Error('mock mail failure');
      ctx.sent.push({ to, code });
    };
    email.sendBookingEmail = async (to, type, details) => {
      if (ctx.emailShouldFail) throw new Error('mock mail failure');
      ctx.bookingEmails.push({ to, type, details });
    };
    ctx.clock = require('../../src/utils/clock');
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
    ctx.bookingEmails = [];
    ctx.emailShouldFail = false;
    ctx.clock.setNow(null);
    await ctx.pool.query(`TRUNCATE ${TABLES} CASCADE`);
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

  ctx.createRoom = async ({ id = `room_${randomUUID().slice(0, 8)}`, name, location = 'Main Campus', capacity = 8, status = 'Active', start = '09:00', end = '20:00', facilities = [] } = {}) => {
    await ctx.pool.query(
      `INSERT INTO rooms (id, name, location, capacity, status, bookable_start, bookable_end, facilities) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, name || `Room ${id}`, location, capacity, status, start, end, facilities]
    );
    return { id, name: name || `Room ${id}`, capacity };
  };

  ctx.createBlock = async (roomId, date, start, end, reason = 'Maintenance') => {
    await ctx.pool.query(
      'INSERT INTO room_blocks (id, room_id, date, start_time, end_time, reason) VALUES ($1,$2,$3,$4,$5,$6)',
      [`blk_${randomUUID()}`, roomId, date, start, end, reason]
    );
  };

  // Inserts directly, skipping API checks, to set up states like Approved or already-started bookings.
  ctx.insertBooking = async ({ studentId, roomId, date, start, end, status = 'Pending', purpose = 'Group study', attendeeCount = 2, reviewedAt = null }) => {
    const id = `bk_${randomUUID()}`;
    await ctx.pool.query(
      `INSERT INTO bookings (id, student_id, room_id, date, start_time, end_time, purpose, attendee_count, status, reviewed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, studentId, roomId, date, start, end, purpose, attendeeCount, status, reviewedAt]
    );
    return id;
  };

  // Fix "now" in Asia/Karachi local time, e.g. setKarachiNow('2026-10-05', '10:30').
  ctx.setKarachiNow = (date, time) => ctx.clock.setNow(`${date}T${time}:00+05:00`);

  ctx.login = async (email, password = 'Str0ngPass1') => (await ctx.request('POST', '/login', { body: { email, password } })).body.data?.token;

  return ctx;
}

module.exports = { useIntegrationServer };
