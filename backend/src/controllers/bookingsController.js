const { randomUUID } = require('node:crypto');
const { query, transaction } = require('../config/db');
const clock = require('../utils/clock');
const { ApiError, validationError } = require('../utils/errors');
const { parseList, pagination } = require('../utils/listQuery');
const { DAY_MS, hhmm, isDateString, isTimeString, karachiInstant, toKarachiIso, toMinutes } = require('../utils/time');
const { BOOKING_WINDOW_DAYS, CANCELLATION_CUTOFF_MINUTES, isValidTimeRange, transition } = require('../domain/bookingRules');
const { describe, recordEvent, sendEmailsAfterCommit } = require('../services/bookingEvents');

const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed'];
const BOOKING_SORTS = { date: 'b.date', createdAt: 'b.created_at', status: 'b.status' };
const PENDING_WARNING = 'Pending requests do not reserve the slot; final approval is not guaranteed.';

function bookingModel(b) {
  return {
    id: b.id, roomId: b.room_id, studentId: b.student_id,
    date: b.date, startTime: hhmm(b.start_time), endTime: hhmm(b.end_time),
    purpose: b.purpose, attendeeCount: b.attendee_count, status: b.status,
    reviewedBy: b.reviewed_by, reviewedAt: toKarachiIso(b.reviewed_at), reviewReason: b.review_reason,
    createdAt: toKarachiIso(b.created_at)
  };
}

const SELECT_WITH_NAMES = `
  SELECT b.*, u.name AS student_name, u.erp AS student_erp, r.name AS room_name, r.location AS room_location, r.capacity AS room_capacity
  FROM bookings b JOIN users u ON u.id = b.student_id JOIN rooms r ON r.id = b.room_id`;

// Booking rule checks shared by submission (D4 9.1) and approval (D4 10.1); each throws the D4 error.
function assertActive(room) {
  if (room.status !== 'Active') throw new ApiError(422, 'ROOM_INACTIVE', 'This room is not available for booking.');
}
function assertFuture(startAt, now) {
  if (startAt <= now) throw new ApiError(422, 'PAST_DATE', 'Start time must be in the future.');
}
function assertWithinHours(room, start, end) {
  if (toMinutes(start) < toMinutes(room.bookable_start) || toMinutes(end) > toMinutes(room.bookable_end)) {
    throw new ApiError(422, 'OUTSIDE_BOOKABLE_HOURS', `This room can be booked between ${hhmm(room.bookable_start)} and ${hhmm(room.bookable_end)}.`);
  }
}
function assertCapacity(room, attendeeCount) {
  if (attendeeCount > room.capacity) throw new ApiError(422, 'CAPACITY_EXCEEDED', `This room holds at most ${room.capacity} people.`);
}
const OVERLAP = 'room_id=$1 AND date=$2 AND start_time < $4 AND end_time > $3';
async function assertNotBlocked(client, roomId, date, start, end) {
  if ((await client.query(`SELECT 1 FROM room_blocks WHERE ${OVERLAP} LIMIT 1`, [roomId, date, start, end])).rows.length) {
    throw new ApiError(422, 'ROOM_BLOCKED', 'The room is closed for part of this time.');
  }
}
async function assertNoApprovedOverlap(client, roomId, date, start, end, excludeId = null) {
  const { rows } = await client.query(
    `SELECT 1 FROM bookings WHERE ${OVERLAP} AND status='Approved' AND id IS DISTINCT FROM $5 LIMIT 1`,
    [roomId, date, start, end, excludeId]
  );
  if (rows.length) throw new ApiError(409, 'BOOKING_CONFLICT', 'An approved booking already uses this time.');
}

function parseCreate(body = {}) {
  const fields = {};
  const { roomId, date, startTime, endTime } = body;
  const purpose = typeof body.purpose === 'string' ? body.purpose.trim() : body.purpose;
  const attendeeCount = body.attendeeCount === undefined ? 1 : body.attendeeCount;
  if (typeof roomId !== 'string' || !roomId.trim() || roomId.length > 100) fields.roomId = 'roomId is required.';
  if (!isDateString(date)) fields.date = 'date is required as YYYY-MM-DD.';
  if (!isTimeString(startTime)) fields.startTime = 'startTime is required as HH:00.';
  if (!isTimeString(endTime)) fields.endTime = 'endTime is required as HH:00.';
  if (typeof purpose !== 'string' || purpose.length < 3 || purpose.length > 200) fields.purpose = 'Purpose must be 3-200 characters.';
  if (!Number.isInteger(attendeeCount) || attendeeCount < 1 || attendeeCount > 50) fields.attendeeCount = 'Attendees must be a whole number from 1 to 50.';
  if (Object.keys(fields).length) throw validationError(fields);
  return { roomId, date, startTime, endTime, purpose, attendeeCount };
}

async function createBooking(req, res) {
  const input = parseCreate(req.body);
  if (!isValidTimeRange(input.startTime, input.endTime)) {
    throw new ApiError(422, 'INVALID_TIME_RANGE', 'Bookings must start and end on the hour and last 1 to 3 hours.');
  }
  const now = clock.now();
  const result = await transaction(async client => {
    const room = (await client.query('SELECT * FROM rooms WHERE id=$1 FOR UPDATE', [input.roomId])).rows[0];
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');

    assertActive(room);
    const startAt = karachiInstant(input.date, input.startTime);
    assertFuture(startAt, now);
    if (startAt.getTime() - now.getTime() > BOOKING_WINDOW_DAYS * DAY_MS) {
      throw new ApiError(422, 'BOOKING_WINDOW_EXCEEDED', `Bookings can be made at most ${BOOKING_WINDOW_DAYS} days ahead.`);
    }
    assertWithinHours(room, input.startTime, input.endTime);
    assertCapacity(room, input.attendeeCount);
    await assertNotBlocked(client, room.id, input.date, input.startTime, input.endTime);
    await assertNoApprovedOverlap(client, room.id, input.date, input.startTime, input.endTime);

    const booking = (await client.query(
      `INSERT INTO bookings (id, student_id, room_id, date, start_time, end_time, purpose, attendee_count, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Pending') RETURNING *`,
      [`bk_${randomUUID()}`, req.user.id, room.id, input.date, input.startTime, input.endTime, input.purpose, input.attendeeCount]
    )).rows[0];
    const message = `Your request for ${describe(booking, room.name)} was submitted and is waiting for review.`;
    await recordEvent(client, { booking, type: 'BOOKING_SUBMITTED', status: 'Pending', performedBy: req.user.id, message });
    return { booking, message };
  });

  await sendEmailsAfterCommit([{ to: req.user.email, type: 'BOOKING_SUBMITTED', message: result.message }]);
  res.status(201).json({ success: true, data: bookingModel(result.booking), warnings: [PENDING_WARNING] });
}

async function listBookings(req, res) {
  const q = req.query;
  const list = parseList(q, BOOKING_SORTS, 'date');
  const fields = { ...list.fields };
  if (q.status !== undefined && !STATUSES.includes(q.status)) fields.status = `status must be one of: ${STATUSES.join(', ')}.`;
  if (q.from !== undefined && !isDateString(q.from)) fields.from = 'from must be YYYY-MM-DD.';
  if (q.to !== undefined && !isDateString(q.to)) fields.to = 'to must be YYYY-MM-DD.';
  if (Object.keys(fields).length) throw validationError(fields);
  const isAdmin = req.user.role === 'Admin';
  if (q.roomId !== undefined && !isAdmin) throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only admins can filter by room.');

  const where = [];
  const params = [];
  const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
  if (!isAdmin) add('b.student_id = ?', req.user.id);
  if (q.status) add('b.status = ?', q.status);
  if (q.from) add('b.date >= ?', q.from);
  if (q.to) add('b.date <= ?', q.to);
  if (q.roomId) add('b.room_id = ?', q.roomId);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = Number((await query(`SELECT COUNT(*) FROM bookings b ${whereSql}`, params)).rows[0].count);
  const tieBreak = list.sort === 'date' ? `, b.start_time ${list.order}` : ', b.date, b.start_time';
  const { rows } = await query(
    `${SELECT_WITH_NAMES} ${whereSql} ORDER BY ${BOOKING_SORTS[list.sort]} ${list.order}${tieBreak}, b.created_at
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, list.limit, list.offset]
  );
  res.json({
    success: true,
    data: rows.map(b => ({
      id: b.id,
      student: { id: b.student_id, name: b.student_name, erp: b.student_erp },
      room: { id: b.room_id, name: b.room_name, location: b.room_location, capacity: b.room_capacity },
      date: b.date, startTime: hhmm(b.start_time), endTime: hhmm(b.end_time),
      purpose: b.purpose, attendeeCount: b.attendee_count, status: b.status,
      reviewReason: b.review_reason, createdAt: toKarachiIso(b.created_at)
    })),
    pagination: pagination(total, list.page, list.limit)
  });
}

// D4 9.3: 404 if missing, 403 if a student asks for someone else's booking.
async function findVisibleBooking(bookingId, user) {
  const b = (await query(`${SELECT_WITH_NAMES} WHERE b.id=$1`, [bookingId])).rows[0];
  if (!b) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  if (user.role !== 'Admin' && b.student_id !== user.id) throw new ApiError(403, 'NOT_RESOURCE_OWNER', 'This booking belongs to another student.');
  return b;
}

async function getBooking(req, res) {
  const b = await findVisibleBooking(req.params.bookingId, req.user);
  res.json({
    success: true,
    data: {
      ...bookingModel(b),
      student: { name: b.student_name, erp: b.student_erp },
      room: { name: b.room_name, location: b.room_location, capacity: b.room_capacity }
    }
  });
}

async function getHistory(req, res) {
  const b = await findVisibleBooking(req.params.bookingId, req.user);
  const { rows } = await query(
    'SELECT type, status, performed_by, reason, created_at FROM booking_events WHERE booking_id=$1 ORDER BY created_at, id', [b.id]
  );
  res.json({
    success: true,
    data: rows.map(e => ({ type: e.type, status: e.status, performedBy: e.performed_by, reason: e.reason, createdAt: toKarachiIso(e.created_at) }))
  });
}

async function cancelBooking(req, res) {
  const isAdmin = req.user.role === 'Admin';
  const raw = req.body?.reason;
  const reason = typeof raw === 'string' ? raw.trim() : raw;
  if (isAdmin && (typeof reason !== 'string' || !reason)) throw validationError({ reason: 'Admins must give a reason for cancelling.' });
  if (reason !== undefined && reason !== null && (typeof reason !== 'string' || reason.length > 300)) {
    throw validationError({ reason: 'Reason must be at most 300 characters.' });
  }
  const visible = await findVisibleBooking(req.params.bookingId, req.user);
  const now = clock.now();

  const result = await transaction(async client => {
    // D4 15.3 / BR15: lock the room row first, then re-read the booking.
    await client.query('SELECT id FROM rooms WHERE id=$1 FOR UPDATE', [visible.room_id]);
    const booking = (await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [visible.id])).rows[0];
    const startAt = karachiInstant(booking.date, booking.start_time);
    const step = transition(booking.status, 'cancel', { by: req.user.role });
    if (!step.ok || (isAdmin && startAt <= now)) {
      throw new ApiError(422, 'INVALID_STATUS_TRANSITION', `A ${booking.status.toLowerCase()} booking cannot be cancelled.`);
    }
    if (!isAdmin && startAt.getTime() - now.getTime() < CANCELLATION_CUTOFF_MINUTES * 60 * 1000) {
      throw new ApiError(422, 'CANCELLATION_CUTOFF_PASSED', 'Bookings can only be cancelled up to 1 hour before they start.');
    }
    const updated = (await client.query(
      `UPDATE bookings SET status='Cancelled', reviewed_by=$2, reviewed_at=$3, review_reason=$4 WHERE id=$1 RETURNING *`,
      [booking.id, isAdmin ? req.user.id : null, isAdmin ? now : null, isAdmin ? reason : null]
    )).rows[0];
    const what = describe(updated, visible.room_name);
    const message = isAdmin
      ? `Your booking for ${what} was cancelled by an admin. Reason: ${reason}`
      : `Your booking for ${what} was cancelled.`;
    await recordEvent(client, { booking: updated, type: 'BOOKING_CANCELLED', status: 'Cancelled', performedBy: req.user.id, reason: reason || null, message });
    return { updated, message };
  });

  await notifyOwner(result.updated.student_id, 'BOOKING_CANCELLED', result.message);
  res.json({ success: true, data: reviewResult(result.updated) });
}

function reviewResult(b) {
  return { id: b.id, status: b.status, reviewedBy: b.reviewed_by, reviewedAt: toKarachiIso(b.reviewed_at), reviewReason: b.review_reason };
}

async function notifyOwner(studentId, type, message) {
  const owner = (await query('SELECT email FROM users WHERE id=$1', [studentId])).rows[0];
  await sendEmailsAfterCommit([{ to: owner.email, type, message }]);
}

// D4 10.1 / BR7 / BR15: recheck every rule that may have changed since submission, under the room-row lock.
async function approveBooking(req, res) {
  const visible = await findVisibleBooking(req.params.bookingId, req.user);
  const now = clock.now();
  const result = await transaction(async client => {
    const room = (await client.query('SELECT * FROM rooms WHERE id=$1 FOR UPDATE', [visible.room_id])).rows[0];
    const booking = (await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [visible.id])).rows[0];
    if (!transition(booking.status, 'approve', { by: 'Admin' }).ok) {
      throw new ApiError(422, 'INVALID_STATUS_TRANSITION', `Only Pending requests can be approved; this one is ${booking.status}.`);
    }
    const start = hhmm(booking.start_time);
    const end = hhmm(booking.end_time);
    assertActive(room);
    assertCapacity(room, booking.attendee_count);
    assertWithinHours(room, start, end);
    assertFuture(karachiInstant(booking.date, start), now);
    await assertNotBlocked(client, room.id, booking.date, start, end);
    await assertNoApprovedOverlap(client, room.id, booking.date, start, end, booking.id);

    const updated = (await client.query(
      `UPDATE bookings SET status='Approved', reviewed_by=$2, reviewed_at=$3, review_reason=NULL WHERE id=$1 RETURNING *`,
      [booking.id, req.user.id, now]
    )).rows[0];
    const message = `Your booking for ${describe(updated, room.name)} was approved.`;
    await recordEvent(client, { booking: updated, type: 'BOOKING_APPROVED', status: 'Approved', performedBy: req.user.id, message });
    return { updated, message };
  });
  await notifyOwner(result.updated.student_id, 'BOOKING_APPROVED', result.message);
  res.json({ success: true, data: reviewResult(result.updated) });
}

// D4 10.2: reject a Pending request, optionally with a reason for the student.
async function rejectBooking(req, res) {
  const raw = req.body?.reason;
  const reason = typeof raw === 'string' ? raw.trim() : raw;
  if (reason !== undefined && reason !== null && (typeof reason !== 'string' || reason.length > 300)) {
    throw validationError({ reason: 'Reason must be at most 300 characters.' });
  }
  const visible = await findVisibleBooking(req.params.bookingId, req.user);
  const now = clock.now();
  const result = await transaction(async client => {
    await client.query('SELECT id FROM rooms WHERE id=$1 FOR UPDATE', [visible.room_id]);
    const booking = (await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [visible.id])).rows[0];
    if (!transition(booking.status, 'reject', { by: 'Admin' }).ok) {
      throw new ApiError(422, 'INVALID_STATUS_TRANSITION', `Only Pending requests can be rejected; this one is ${booking.status}.`);
    }
    const updated = (await client.query(
      `UPDATE bookings SET status='Rejected', reviewed_by=$2, reviewed_at=$3, review_reason=$4 WHERE id=$1 RETURNING *`,
      [booking.id, req.user.id, now, reason || null]
    )).rows[0];
    const what = describe(updated, visible.room_name);
    const message = reason
      ? `Your request for ${what} was rejected. Reason: ${reason}`
      : `Your request for ${what} was rejected.`;
    await recordEvent(client, { booking: updated, type: 'BOOKING_REJECTED', status: 'Rejected', performedBy: req.user.id, reason: reason || null, message });
    return { updated, message };
  });
  await notifyOwner(result.updated.student_id, 'BOOKING_REJECTED', result.message);
  res.json({ success: true, data: reviewResult(result.updated) });
}

module.exports = { createBooking, listBookings, getBooking, getHistory, cancelBooking, approveBooking, rejectBooking, bookingModel };
