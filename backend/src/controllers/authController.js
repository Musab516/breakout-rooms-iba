const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, query } = require('../config/db');
const { failure, publicUser } = require('../utils/api');
const { cleanEmail, isIbaEmail, validCode, registrationErrors } = require('../utils/validators');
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
    catch (error) { await client.query('ROLLBACK'); return failure(res, 503, 'EMAIL_PROVIDER_UNAVAILABLE', 'Verification email could not be sent.'); }
    await client.query('COMMIT');
    return res.status(201).json({ success: true, data: publicUser(rows[0]), warnings: ['Verification code sent to the registered email.'] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return isUniqueViolation(err) ? duplicateResponse(res, err) : next(err);
  } finally { client.release(); }
}

async function verifyEmail(req, res, next) {
  const email = cleanEmail(req.body?.email);
  const code = req.body?.code;
  if (!isIbaEmail(email) || !validCode(code)) return failure(res, 400, 'VALIDATION_ERROR', 'Provide a valid IBA email and a 6-digit code.');
  const client = await pool.connect().catch(next);
  if (!client) return;
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id,email_verified FROM users WHERE email=$1 FOR UPDATE', [email]);
    if (!found.rows.length) { await client.query('ROLLBACK'); return failure(res, 404, 'USER_NOT_FOUND', 'User not found.'); }
    const user = found.rows[0];
    const latest = await client.query(
      'SELECT id,code_hash,expires_at,consumed_at FROM email_verification_codes WHERE user_id=$1 ORDER BY id DESC LIMIT 1 FOR UPDATE', [user.id]
    );
    const rec = latest.rows[0];
    const valid = !user.email_verified && rec && !rec.consumed_at && new Date(rec.expires_at).getTime() > Date.now()
      && matchesCode(codeDigest(user.id, code), rec.code_hash);
    if (!valid) { await client.query('ROLLBACK'); return failure(res, 400, 'INVALID_VERIFICATION_CODE', 'Incorrect, expired or used verification code.'); }
    await client.query('UPDATE email_verification_codes SET consumed_at=NOW() WHERE id=$1', [rec.id]);
    await client.query('UPDATE users SET email_verified=true WHERE id=$1', [user.id]);
    await client.query('COMMIT');
    return res.json({ success: true, data: { emailVerified: true } });
  } catch (err) { await client.query('ROLLBACK').catch(() => {}); return next(err); }
  finally { client.release(); }
}

async function resendVerification(req, res, next) {
  const email = cleanEmail(req.body?.email);
  if (!isIbaEmail(email)) return failure(res, 400, 'VALIDATION_ERROR', 'Provide a valid IBA email.');
  const client = await pool.connect().catch(next);
  if (!client) return;
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id,email_verified FROM users WHERE email=$1 FOR UPDATE', [email]);
    if (!found.rows.length) { await client.query('ROLLBACK'); return failure(res, 404, 'USER_NOT_FOUND', 'User not found.'); }
    const user = found.rows[0];
    if (user.email_verified) { await client.query('ROLLBACK'); return failure(res, 422, 'INVALID_STATUS_TRANSITION', 'Account is already verified.'); }
    const latest = await client.query('SELECT created_at FROM email_verification_codes WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [user.id]);
    if (latest.rows[0] && Date.now() - new Date(latest.rows[0].created_at).getTime() < 60000) {
      await client.query('ROLLBACK');
      return failure(res, 429, 'RATE_LIMITED', 'Please wait one minute before requesting another code.');
    }
    await client.query('UPDATE email_verification_codes SET consumed_at=NOW() WHERE user_id=$1 AND consumed_at IS NULL', [user.id]);
    const code = createCode();
    await client.query(`INSERT INTO email_verification_codes(user_id,code_hash,expires_at)
      VALUES ($1,$2,NOW()+INTERVAL '15 minutes')`, [user.id, codeDigest(user.id, code)]);
    try { await sendVerificationCode(email, code); }
    catch (err) { await client.query('ROLLBACK'); return failure(res, 503, 'EMAIL_PROVIDER_UNAVAILABLE', 'Verification email could not be sent.'); }
    await client.query('COMMIT');
    return res.json({ success: true, data: { verificationCodeSent: true } });
  } catch (err) { await client.query('ROLLBACK').catch(() => {}); return next(err); }
  finally { client.release(); }
}

async function login(req, res, next) {
  const email = cleanEmail(req.body?.email);
  const password = req.body?.password;
  if (!email || typeof password !== 'string') return failure(res, 400, 'VALIDATION_ERROR', 'Email and password are required.');
  try {
    const found = await query('SELECT id,name,email,role,email_verified,password_hash FROM users WHERE email=$1', [email]);
    const user = found.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return failure(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (user.role === 'Student' && !user.email_verified) return failure(res, 403, 'EMAIL_NOT_VERIFIED', 'Verify your IBA email before signing in.');
    const token = jwt.sign({ role: user.role }, process.env.JWT_SECRET, { subject: user.id, expiresIn: '1h', algorithm: 'HS256' });
    return res.json({ success: true, data: { token, tokenType: 'Bearer', expiresIn: 3600, user: { id: user.id, name: user.name, role: user.role } } });
  } catch (err) { return next(err); }
}

function me(req, res) { return res.json({ success: true, data: publicUser(req.user) }); }
module.exports = { register, verifyEmail, resendVerification, login, me };
