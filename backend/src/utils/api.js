function failure(res, status, code, message) {
  return res.status(status).json({ success: false, error: { code, message } });
}
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    erp: user.erp,
    role: user.role,
    emailVerified: user.email_verified,
    createdAt: user.created_at
  };
}
module.exports = { failure, publicUser };
