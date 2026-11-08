const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const { failure } = require('../utils/api');

async function authenticate(req, res, next) {
  const authorization = req.get('authorization') || '';
  const found = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!found) return failure(res, 401, 'TOKEN_MISSING', 'Bearer token required.');
  let decoded;
  try { decoded = jwt.verify(found[1], process.env.JWT_SECRET, { algorithms: ['HS256'] }); }
  catch (e) { return failure(res, 401, e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN', 'Invalid or expired access token.'); }
  try {
    const { rows } = await query('SELECT id, name, email, erp, role, email_verified, created_at FROM users WHERE id=$1', [decoded.sub]);
    if (!rows.length || (rows[0].role === 'Student' && !rows[0].email_verified)) return failure(res, 401, 'INVALID_TOKEN', 'Account not available.');
    req.user = rows[0]; // role comes from DB, not just token.
    return next();
  } catch (err) { return next(err); }
}
function requireRole(role) { return (req, res, next) => req.user?.role === role ? next() : failure(res, 403, 'FORBIDDEN_ROLE', 'Permission denied.'); }
module.exports = { authenticate, requireRole };
