const { randomUUID } = require('node:crypto');
const email = require('./email');

function describe(booking, roomName) {
  return `${roomName} on ${booking.date}, ${booking.start_time.slice(0, 5)}-${booking.end_time.slice(0, 5)}`;
}

// D4 BR11: history for every event, plus an in-app notification for the owning student
// (BOOKING_COMPLETED is history only). Must run inside the caller's transaction.
async function recordEvent(client, { booking, type, status, performedBy = null, reason = null, message }) {
  await client.query(
    `INSERT INTO booking_events (id, booking_id, type, status, performed_by, reason, created_at)
     VALUES ($1,$2,$3,$4,$5,$6, clock_timestamp())`,
    [`evt_${randomUUID()}`, booking.id, type, status, performedBy, reason]
  );
  if (type !== 'BOOKING_COMPLETED') {
    await client.query(
      'INSERT INTO notifications (id, user_id, booking_id, type, message) VALUES ($1,$2,$3,$4,$5)',
      [`ntf_${randomUUID()}`, booking.student_id, booking.id, type, message]
    );
  }
}

// D4 BR12: email is attempted only after commit; a failure is logged and never undoes the change.
async function sendEmailsAfterCommit(items) {
  for (const { to, type, message } of items) {
    try { await email.sendBookingEmail(to, type, { message }); }
    catch (err) { console.error(`Booking email failed (${type} to ${to}):`, err.code || '', err.response || err.message); }
  }
}

module.exports = { describe, recordEvent, sendEmailsAfterCommit };
