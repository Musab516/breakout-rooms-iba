const { randomUUID } = require('node:crypto');
const { query, transaction } = require('../config/db');
const clock = require('../utils/clock');
const { describe, recordEvent, sendEmailsAfterCommit } = require('./bookingEvents');
const { sendBookingEmail } = require('./email');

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
  const reminders = await runBookingReminders(now);
  return { expired, completed, reminders };
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;
// Remind once, within a day of the start. A booking approved inside that day is
// skipped: the approval email arrived moments ago and already says when and where.
const REMINDER_WINDOW_HOURS = 24;

async function runBookingReminders(now = clock.now()) {
  const reminders = await transaction(async client => {
    const { rows } = await client.query(
      `SELECT b.id, b.student_id, b.date, b.start_time, b.end_time, b.attendee_count,
              r.name AS room_name, r.location, u.email
       FROM bookings b
       JOIN rooms r ON r.id=b.room_id
       JOIN users u ON u.id=b.student_id
       WHERE b.status='Approved'
         AND (b.date + b.start_time) AT TIME ZONE 'Asia/Karachi' > $1
         AND (b.date + b.start_time) AT TIME ZONE 'Asia/Karachi' <= $1 + $2::interval
         AND COALESCE(b.reviewed_at, b.created_at) <= (b.date + b.start_time) AT TIME ZONE 'Asia/Karachi' - $2::interval
         AND (
           NOT EXISTS (SELECT 1 FROM booking_reminders br WHERE br.booking_id=b.id)
           OR EXISTS (SELECT 1 FROM booking_reminders br WHERE br.booking_id=b.id AND br.email_sent_at IS NULL AND br.email_attempts < 3)
         )
       ORDER BY b.date, b.start_time
       FOR UPDATE OF b SKIP LOCKED`, [now, `${REMINDER_WINDOW_HOURS} hours`]
    );
    const due = [];
    for (const booking of rows) {
      const created = await client.query(
        'INSERT INTO booking_reminders (booking_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING booking_id',
        [booking.id]
      );
      if (created.rowCount) {
        const message = `Reminder: your approved booking for ${describe(booking, booking.room_name)} is coming up. Location: ${booking.location}. Group size: ${booking.attendee_count}.`;
        await client.query(
          'INSERT INTO notifications (id, user_id, booking_id, type, message) VALUES ($1,$2,$3,$4,$5)',
          [`ntf_${randomUUID()}`, booking.student_id, booking.id, 'BOOKING_REMINDER', message]
        );
      }
      const attempt = await client.query(
        `UPDATE booking_reminders SET email_attempts=email_attempts+1, last_attempt_at=$2, last_email_error=NULL
         WHERE booking_id=$1 AND email_sent_at IS NULL AND email_attempts < 3 RETURNING booking_id`,
        [booking.id, now]
      );
      if (attempt.rowCount) {
        due.push({ to: booking.email, bookingId: booking.id, roomName: booking.room_name, date: booking.date,
          startTime: booking.start_time, endTime: booking.end_time, location: booking.location,
          attendeeCount: booking.attendee_count });
      }
    }
    return due;
  });

  for (const booking of reminders) {
    const message = `Your approved booking for ${describe({ date: booking.date, start_time: booking.startTime, end_time: booking.endTime }, booking.roomName)} is coming up. Location: ${booking.location}. Group size: ${booking.attendeeCount}.`;
    try {
      await sendBookingEmail(booking.to, 'BOOKING_REMINDER', { message });
      await query('UPDATE booking_reminders SET email_sent_at=$2, last_email_error=NULL WHERE booking_id=$1', [booking.bookingId, now]);
    } catch (err) {
      await query('UPDATE booking_reminders SET last_email_error=$2 WHERE booking_id=$1', [booking.bookingId, String(err.message || err).slice(0, 500)]);
      console.error(`Booking reminder email failed (${err.code || err.message}).`);
    }
  }
  return reminders.length;
}

function startBookingJobs(intervalMs = FIFTEEN_MINUTES) {
  const run = () => runBookingTransitions()
    .then(r => { if (r.expired || r.completed || r.reminders) console.log(`Booking jobs: ${r.expired} expired, ${r.completed} completed, ${r.reminders} reminders.`); })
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

module.exports = { runBookingTransitions, runBookingReminders, startBookingJobs, runJobsIfDue, EXPIRED_REASON };
