const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, query } = require('../config/db');
const { failure, publicUser } = require('../utils/api');
const { cleanEmail, isIbaEmail, validCode, registrationErrors, loginErrors } = require('../utils/validators');
const { createCode, codeDigest, matchesCode } = require('../services/verification');
const { sendVerificationCode } = require('../services/email');

function isUniqueViolation(err) { return err && err.code === '23505'; }
function duplicateResponse(res, err) {
  if (/erp/i.test(err.constraint || '')) {
    return failure(res, 409, 'ERP_ALREADY_REGISTERED', 'ERP number is already registered.', { erp: 'This ERP is already registered.' });
  }
  return failure(res, 409, 'EMAIL_ALREADY_REGISTERED', 'Email is already registered.', { email: 'This email is already registered.' });
}

async function register(req, res, next) {
  const { name, erp, password } = req.body || {};
  const email = cleanEmail(req.body?.email);
  const fields = registrationErrors({ name, email, erp, password });
  if (Object.keys(fields).length) return failure(res, 400, 'VALIDATION_ERROR', 'Some fields are invalid.', fields);
  const client = await pool.connect().catch(next);
  if (!client) return;
  try {
    await client.query('BEGIN');
    const id = `usr_${randomUUID()}`;
    const hash = await bcrypt.hash(password, 12);
    const { rows } = await client.query(
      `INSERT INTO users (id, name, email, erp, password_hash, role, email_verified)
       VALUES ($1,$2,$3,$4,$5,'Student',false)
       RETURNING id,name,email,erp,role,email_verified,created_at`,
      [id, name.trim(), email, erp, hash]
    );
    const code = createCode();
    await client.query(
      `INSERT INTO email_verification_codes(user_id, code_hash, expires_at)
       VALUES($1,$2,NOW() + INTERVAL '15 minutes')`, [id, codeDigest(id, code)]
    );
    try { await sendVerificationCode(email, code); }
    catch (error) {
      console.error('Verification email failed:', error.code || '', error.response || error.message);
      await client.query('ROLLBACK');
      return failure(res, 503, 'EMAIL_PROVIDER_UNAVAILABLE', 'Verification email could not be sent.');
    }
    await client.query('COMMIT');
    return res.status(201).json({ success: true, data: publicUser(rows[0]), warnings: ['Verification code sent to the registered email.'] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return isUniqueViolation(err) ? duplicateResponse(res, err) : next(err);
  } finally { client.release(); }
}

const MAX_CODE_ATTEMPTS = 5;
const TOKEN_TTL_SECONDS = 3600;
const RESEND_COOLDOWN_SECONDS = 60;
const EMAIL_FIELD_ERROR = 'Use your IBA email ending in @khi.iba.edu.pk.';

function invalidCode(res, locked) {
  const message = locked
    ? 'Too many incorrect attempts. Request a new code.'
    : 'Incorrect, expired or used verification code.';
  return failure(res, 400, 'INVALID_VERIFICATION_CODE', message, { code: message });
}

async function verifyEmail(req, res, next) {
  const email = cleanEmail(req.body?.email);
  const code = req.body?.code;
  const fields = {};
  if (!isIbaEmail(email)) fields.email = EMAIL_FIELD_ERROR;
  if (!validCode(code)) fields.code = 'Enter the 6-digit code from your email.';
  if (Object.keys(fields).length) return failure(res, 400, 'VALIDATION_ERROR', 'Some fields are invalid.', fields);
  const client = await pool.connect().catch(next);
  if (!client) return;
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id,email_verified FROM users WHERE email=$1 FOR UPDATE', [email]);
    if (!found.rows.length) { await client.query('ROLLBACK'); return failure(res, 404, 'USER_NOT_FOUND', 'User not found.'); }
    const user = found.rows[0];
    const latest = await client.query(
      `SELECT id, code_hash, consumed_at, failed_attempts, expires_at > NOW() AS live
       FROM email_verification_codes WHERE user_id=$1 ORDER BY id DESC LIMIT 1 FOR UPDATE`, [user.id]
    );
    const rec = latest.rows[0];
    if (user.email_verified || !rec || rec.consumed_at || !rec.live) {
      await client.query('ROLLBACK');
      return invalidCode(res, rec && rec.failed_attempts >= MAX_CODE_ATTEMPTS);
    }
    if (!matchesCode(codeDigest(user.id, code), rec.code_hash)) {
      const attempts = rec.failed_attempts + 1;
      await client.query(
        `UPDATE email_verification_codes
         SET failed_attempts=$2::smallint, consumed_at = CASE WHEN $2::smallint >= $3::smallint THEN NOW() ELSE consumed_at END
         WHERE id=$1`, [rec.id, attempts, MAX_CODE_ATTEMPTS]
      );
      await client.query('COMMIT');
      return invalidCode(res, attempts >= MAX_CODE_ATTEMPTS);
    }
    await client.query('UPDATE email_verification_codes SET consumed_at=NOW() WHERE id=$1', [rec.id]);
    await client.query('UPDATE users SET email_verified=true WHERE id=$1', [user.id]);
    await client.query('COMMIT');
    return res.json({ success: true, data: { emailVerified: true } });
  } catch (err) { await client.query('ROLLBACK').catch(() => {}); return next(err); }
  finally { client.release(); }
}

async function resendVerification(req, res, next) {
  const email = cleanEmail(req.body?.email);
  if (!isIbaEmail(email)) return failure(res, 400, 'VALIDATION_ERROR', 'Some fields are invalid.', { email: EMAIL_FIELD_ERROR });
  const client = await pool.connect().catch(next);
  if (!client) return;
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id,email_verified FROM users WHERE email=$1 FOR UPDATE', [email]);
    if (!found.rows.length) { await client.query('ROLLBACK'); return failure(res, 404, 'USER_NOT_FOUND', 'User not found.'); }
    const user = found.rows[0];
    if (user.email_verified) { await client.query('ROLLBACK'); return failure(res, 422, 'INVALID_STATUS_TRANSITION', 'Account is already verified.'); }
    const latest = await client.query(
      `SELECT CEIL(EXTRACT(EPOCH FROM (created_at + make_interval(secs => $2) - NOW())))::int AS wait
       FROM email_verification_codes WHERE user_id=$1 ORDER BY id DESC LIMIT 1`, [user.id, RESEND_COOLDOWN_SECONDS]
    );
    const wait = latest.rows[0]?.wait;
    if (wait > 0) {
      await client.query('ROLLBACK');
      res.set('Retry-After', String(wait));
      return failure(res, 429, 'RATE_LIMITED', `Please wait ${wait} seconds before requesting another code.`);
    }
    await client.query('UPDATE email_verification_codes SET consumed_at=NOW() WHERE user_id=$1 AND consumed_at IS NULL', [user.id]);
    const code = createCode();
    await client.query(`INSERT INTO email_verification_codes(user_id,code_hash,expires_at)
      VALUES ($1,$2,NOW()+INTERVAL '15 minutes')`, [user.id, codeDigest(user.id, code)]);
    try { await sendVerificationCode(email, code); }
    catch (error) {
      console.error('Verification email failed:', error.code || '', error.response || error.message);
      await client.query('ROLLBACK');
      return failure(res, 503, 'EMAIL_PROVIDER_UNAVAILABLE', 'Verification email could not be sent.');
    }
    await client.query('COMMIT');
    return res.json({ success: true, data: { verificationCodeSent: true, resendAvailableInSeconds: RESEND_COOLDOWN_SECONDS } });
  } catch (err) { await client.query('ROLLBACK').catch(() => {}); return next(err); }
  finally { client.release(); }
}

let dummyHash;
function timingSafeMiss(password) {
  dummyHash ||= bcrypt.hash('timing-equaliser-not-a-real-password', 12);
  return dummyHash.then(hash => bcrypt.compare(password, hash)).then(() => false);
}

async function login(req, res, next) {
  const email = cleanEmail(req.body?.email);
  const password = req.body?.password;
  const fields = loginErrors({ email, password });
  if (Object.keys(fields).length) return failure(res, 400, 'VALIDATION_ERROR', 'Some fields are invalid.', fields);
  try {
    const found = await query('SELECT id,name,email,role,email_verified,password_hash FROM users WHERE email=$1', [email]);
    const user = found.rows[0];
    const passwordOk = user ? await bcrypt.compare(password, user.password_hash) : await timingSafeMiss(password);
    if (!passwordOk) return failure(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    if (user.role === 'Student' && !user.email_verified) return failure(res, 403, 'EMAIL_NOT_VERIFIED', 'Verify your IBA email before signing in.');
    const token = jwt.sign({ role: user.role }, process.env.JWT_SECRET, { subject: user.id, expiresIn: TOKEN_TTL_SECONDS, algorithm: 'HS256' });
    return res.json({
      success: true,
      data: { token, tokenType: 'Bearer', expiresIn: TOKEN_TTL_SECONDS, user: { id: user.id, name: user.name, role: user.role } }
    });
  } catch (err) { return next(err); }
}

function me(req, res) { return res.json({ success: true, data: publicUser(req.user) }); }
module.exports = { register, verifyEmail, resendVerification, login, me };
