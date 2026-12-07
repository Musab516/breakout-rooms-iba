const { query } = require('../config/db');
const { ApiError, validationError } = require('../utils/errors');
const { parseList, pagination } = require('../utils/listQuery');
const { toKarachiIso } = require('../utils/time');

function notificationModel(n) {
  return { id: n.id, bookingId: n.booking_id, type: n.type, message: n.message, read: n.read, createdAt: toKarachiIso(n.created_at) };
}

// D4 12.1: the signed-in user's notifications, newest first.
async function listNotifications(req, res) {
  const list = parseList(req.query, { createdAt: 'created_at' }, 'createdAt');
  const fields = { ...list.fields };
  const { unreadOnly } = req.query;
  if (unreadOnly !== undefined && !['true', 'false'].includes(unreadOnly)) fields.unreadOnly = 'unreadOnly must be true or false.';
  if (Object.keys(fields).length) throw validationError(fields);

  const where = `user_id=$1${unreadOnly === 'true' ? ' AND read=false' : ''}`;
  const total = Number((await query(`SELECT COUNT(*) FROM notifications WHERE ${where}`, [req.user.id])).rows[0].count);
  const { rows } = await query(
    `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [req.user.id, list.limit, list.offset]
  );
  res.json({ success: true, data: rows.map(notificationModel), pagination: pagination(total, list.page, list.limit) });
}

// D4 12.2: 404 if missing, 403 if it belongs to someone else.
async function markRead(req, res) {
  const n = (await query('SELECT id, user_id FROM notifications WHERE id=$1', [req.params.notificationId])).rows[0];
  if (!n) throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  if (n.user_id !== req.user.id) throw new ApiError(403, 'NOT_RESOURCE_OWNER', 'This notification belongs to another user.');
  await query('UPDATE notifications SET read=true WHERE id=$1', [n.id]);
  res.json({ success: true, data: { id: n.id, read: true } });
}

module.exports = { listNotifications, markRead };
