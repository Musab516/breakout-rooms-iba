const { toKarachiIso } = require('./time');
function failure(res, status, code, message, fields) {
  const error = fields ? { code, message, fields } : { code, message };
  return res.status(status).json({ success: false, error });
}
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    erp: user.erp,
    role: user.role,
    emailVerified: user.email_verified,
    createdAt: toKarachiIso(user.created_at)
  };
}
module.exports = { failure, publicUser };
