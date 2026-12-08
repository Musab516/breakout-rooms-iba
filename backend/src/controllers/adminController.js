const { query } = require('../config/db');
const clock = require('../utils/clock');
const { addDays, hhmm, karachiDate } = require('../utils/time');
const { BOOKING_WINDOW_DAYS } = require('../domain/bookingRules');

async function getOverview(req, res) {
  const now = clock.now();
  const today = karachiDate(now);
  const through = addDays(today, BOOKING_WINDOW_DAYS);
  const [counts, closures] = await Promise.all([
    query(
      `SELECT
        (SELECT COUNT(*)::int FROM rooms WHERE status='Active') AS active_rooms,
        (SELECT COUNT(*)::int FROM bookings WHERE status='Pending'
          AND (date + start_time) AT TIME ZONE 'Asia/Karachi' > $1) AS pending_requests,
        (SELECT COUNT(*)::int FROM room_blocks
          WHERE date BETWEEN $2 AND $3
            AND (date + end_time) AT TIME ZONE 'Asia/Karachi' > $1) AS upcoming_closures`,
      [now, today, through]
    ),
    query(
      `SELECT b.id, b.date, b.start_time, b.end_time, b.reason, r.id AS room_id, r.name AS room_name, r.location
       FROM room_blocks b JOIN rooms r ON r.id=b.room_id
       WHERE b.date BETWEEN $1 AND $2 AND (b.date + b.end_time) AT TIME ZONE 'Asia/Karachi' > $3
       ORDER BY b.date, b.start_time LIMIT 5`,
      [today, through, now]
    )
  ]);
  const row = counts.rows[0];
  res.json({
    success: true,
    data: {
      activeRooms: row.active_rooms,
      pendingRequests: row.pending_requests,
      upcomingClosures: row.upcoming_closures,
      closures: closures.rows.map(b => ({
        id: b.id, roomId: b.room_id, roomName: b.room_name, location: b.location,
        date: b.date, startTime: hhmm(b.start_time), endTime: hhmm(b.end_time), reason: b.reason
      }))
    }
  });
}

module.exports = { getOverview };
