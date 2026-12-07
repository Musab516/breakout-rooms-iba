const { query, transaction } = require('../config/db');
const clock = require('../utils/clock');
const { describe, recordEvent, sendEmailsAfterCommit } = require('./bookingEvents');

const EXPIRED_REASON = 'Request expired before approval';
const STARTED = `(date + start_time) AT TIME ZONE 'Asia/Karachi' <= $2`;
const ENDED = `(date + end_time) AT TIME ZONE 'Asia/Karachi' <= $2`;

// D4 BR13/BR14: Pending requests whose start has passed become Rejected; Approved bookings whose
// end has passed become Completed. Each room is handled in its own transaction under the room-row
// lock (BR15). The status conditions make reruns safe: nothing is updated or recorded twice.
async function runBookingTransitions(now = clock.now()) {
  const { rows: rooms } = await query(
    `SELECT DISTINCT room_id FROM bookings
     WHERE (status='Pending' AND ${STARTED.replace('$2', '$1')}) OR (status='Approved' AND ${ENDED.replace('$2', '$1')})`,
    [now]
  );
  const emails = [];
  let expired = 0;
  let completed = 0;

  for (const { room_id: roomId } of rooms) {
    await transaction(async client => {
      const room = (await client.query('SELECT id, name FROM rooms WHERE id=$1 FOR UPDATE', [roomId])).rows[0];

      const rejected = (await client.query(
        `UPDATE bookings SET status='Rejected', reviewed_at=$2, review_reason=$3
         WHERE room_id=$1 AND status='Pending' AND ${STARTED} RETURNING *`,
        [roomId, now, EXPIRED_REASON]
      )).rows;
      for (const booking of rejected) {
        const message = `Your request for ${describe(booking, room.name)} expired before it was reviewed.`;
        await recordEvent(client, { booking, type: 'BOOKING_REJECTED', status: 'Rejected', reason: EXPIRED_REASON, message });
        emails.push({ studentId: booking.student_id, type: 'BOOKING_REJECTED', message });
      }

      const done = (await client.query(
        `UPDATE bookings SET status='Completed' WHERE room_id=$1 AND status='Approved' AND ${ENDED} RETURNING *`,
        [roomId, now]
      )).rows;
      for (const booking of done) {
        await recordEvent(client, { booking, type: 'BOOKING_COMPLETED', status: 'Completed' });
      }
      expired += rejected.length;
      completed += done.length;
    });
  }

  if (emails.length) {
    const ids = [...new Set(emails.map(e => e.studentId))];
    const { rows } = await query('SELECT id, email FROM users WHERE id = ANY($1)', [ids]);
    const emailOf = Object.fromEntries(rows.map(u => [u.id, u.email]));
    await sendEmailsAfterCommit(emails.map(e => ({ to: emailOf[e.studentId], type: e.type, message: e.message })));
  }
  return { expired, completed };
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function startBookingJobs(intervalMs = FIFTEEN_MINUTES) {
  const run = () => runBookingTransitions()
    .then(r => { if (r.expired || r.completed) console.log(`Booking jobs: ${r.expired} expired, ${r.completed} completed.`); })
    .catch(err => console.error('Booking jobs failed:', err.message));
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}

// Serverless hosts (Vercel) have no long-running timer, so run the job from incoming requests instead,
// at most once per interval per instance. Approval rechecks the start time, so a late run is harmless.
let lastRun = 0;
let running = null;
async function runJobsIfDue(intervalMs = 5 * 60 * 1000) {
  const now = clock.now().getTime();
  if (running || (now >= lastRun && now - lastRun < intervalMs)) return running;
  lastRun = now;
  running = runBookingTransitions()
    .catch(err => console.error('Booking jobs failed:', err.message))
    .finally(() => { running = null; });
  return running;
}

module.exports = { runBookingTransitions, startBookingJobs, runJobsIfDue, EXPIRED_REASON };
