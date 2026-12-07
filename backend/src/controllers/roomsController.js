const { randomUUID } = require('node:crypto');
const { query } = require('../config/db');
const clock = require('../utils/clock');
const { ApiError, validationError } = require('../utils/errors');
const { parseIntParam, parseList, pagination } = require('../utils/listQuery');
const { addDays, hhmm, isDateString, isTimeString, karachiDate, toMinutes } = require('../utils/time');
const { BOOKING_WINDOW_DAYS, overlaps } = require('../domain/bookingRules');

const ROOM_SORTS = { name: 'name', capacity: 'capacity', location: 'location' };

function roomSummary(r) {
  return { id: r.id, name: r.name, location: r.location, capacity: r.capacity, status: r.status };
}

function roomDetail(r, blocks) {
  const detail = {
    ...roomSummary(r),
    bookableHours: { start: hhmm(r.bookable_start), end: hhmm(r.bookable_end) },
    facilities: r.facilities
  };
  if (blocks) detail.blocks = blocks.map(b => ({ id: b.id, date: b.date, startTime: hhmm(b.start_time), endTime: hhmm(b.end_time), reason: b.reason }));
  return detail;
}

async function findVisibleRoom(roomId, user) {
  const { rows } = await query('SELECT * FROM rooms WHERE id=$1', [roomId]);
  const room = rows[0];
  if (!room || (user.role !== 'Admin' && room.status !== 'Active')) {
    throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
  }
  return room;
}

async function listRooms(req, res) {
  const q = req.query;
  const list = parseList(q, ROOM_SORTS, 'name');
  const fields = { ...list.fields };
  const status = q.status ?? 'Active';
  if (!['Active', 'Inactive', 'All'].includes(status)) fields.status = 'status must be Active, Inactive or All.';
  if (q.location !== undefined && (typeof q.location !== 'string' || q.location.length > 100)) fields.location = 'location must be at most 100 characters.';
  const minCapacity = parseIntParam(q.minCapacity, 1, 50);
  if (minCapacity.error) fields.minCapacity = 'minCapacity must be between 1 and 50.';
  if (Object.keys(fields).length) throw validationError(fields);
  if (req.user.role !== 'Admin' && status !== 'Active') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Students can only list Active rooms.');

  const where = [];
  const params = [];
  if (status !== 'All') { params.push(status); where.push(`status = $${params.length}`); }
  if (q.location?.trim()) { params.push(`%${q.location.trim()}%`); where.push(`location ILIKE $${params.length}`); }
  if (minCapacity.value) { params.push(minCapacity.value); where.push(`capacity >= $${params.length}`); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = Number((await query(`SELECT COUNT(*) FROM rooms ${whereSql}`, params)).rows[0].count);
  const { rows } = await query(
    `SELECT * FROM rooms ${whereSql} ORDER BY ${ROOM_SORTS[list.sort]} ${list.order}, name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, list.limit, list.offset]
  );
  res.json({ success: true, data: rows.map(roomSummary), pagination: pagination(total, list.page, list.limit) });
}

async function getRoom(req, res) {
  const room = await findVisibleRoom(req.params.roomId, req.user);
  let blocks;
  if (req.user.role === 'Admin') {
    const today = karachiDate(clock.now());
    blocks = (await query(
      'SELECT * FROM room_blocks WHERE room_id=$1 AND date >= $2 ORDER BY date, start_time', [room.id, today]
    )).rows;
  }
  res.json({ success: true, data: roomDetail(room, blocks) });
}

async function getAvailability(req, res) {
  const { date } = req.query;
  if (!isDateString(date)) throw validationError({ date: 'date is required as YYYY-MM-DD.' });
  const room = await findVisibleRoom(req.params.roomId, req.user);
  const today = karachiDate(clock.now());
  if (date < today) throw new ApiError(422, 'PAST_DATE', 'Date is in the past.');
  if (date > addDays(today, BOOKING_WINDOW_DAYS)) {
    throw new ApiError(422, 'BOOKING_WINDOW_EXCEEDED', `Date is more than ${BOOKING_WINDOW_DAYS} days ahead.`);
  }

  const [blocks, bookings] = await Promise.all([
    query('SELECT start_time, end_time FROM room_blocks WHERE room_id=$1 AND date=$2', [room.id, date]),
    query(`SELECT start_time, end_time, status FROM bookings
           WHERE room_id=$1 AND date=$2 AND status IN ('Approved','Pending')`, [room.id, date])
  ]);

  const slots = [];
  for (let m = toMinutes(room.bookable_start); m + 60 <= toMinutes(room.bookable_end); m += 60) {
    const start = `${String(m / 60).padStart(2, '0')}:00`;
    const end = `${String(m / 60 + 1).padStart(2, '0')}:00`;
    const hits = list => list.filter(r => overlaps(start, end, r.start_time, r.end_time));
    let status = 'Available';
    if (hits(blocks.rows).length) status = 'Blocked';
    else if (hits(bookings.rows.filter(b => b.status === 'Approved')).length) status = 'Booked';
    slots.push({ start, end, status, pendingRequests: hits(bookings.rows.filter(b => b.status === 'Pending')).length });
  }
  res.json({ success: true, data: { roomId: room.id, date, slots } });
}

const isHourTime = t => isTimeString(t) && t.endsWith(':00');
const textField = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;

// D4 11.1: add a room (admin).
async function createRoom(req, res) {
  const body = req.body || {};
  const fields = {};
  if (!textField(body.name, 2, 100)) fields.name = 'Name must be 2-100 characters.';
  if (!textField(body.location, 2, 100)) fields.location = 'Location must be 2-100 characters.';
  if (!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > 50) fields.capacity = 'Capacity must be a whole number from 1 to 50.';
  const hours = body.bookableHours;
  if (!hours || typeof hours !== 'object' || !isHourTime(hours.start) || !isHourTime(hours.end) || toMinutes(hours.start) >= toMinutes(hours.end)) {
    fields.bookableHours = 'Hours need a start and end on the hour (HH:00), with start before end.';
  }
  const status = body.status ?? 'Active';
  if (!['Active', 'Inactive'].includes(status)) fields.status = 'Status must be Active or Inactive.';
  const facilities = body.facilities ?? [];
  if (!Array.isArray(facilities) || facilities.length > 20 || !facilities.every(f => textField(f, 1, 50))) {
    fields.facilities = 'Facilities must be a list of up to 20 names, each 1-50 characters.';
  }
  if (Object.keys(fields).length) throw validationError(fields);

  const name = body.name.trim();
  const duplicate = () => new ApiError(409, 'ROOM_NAME_EXISTS', 'A room with this name already exists.', { name: 'A room with this name already exists.' });
  if ((await query('SELECT 1 FROM rooms WHERE lower(name)=lower($1)', [name])).rows.length) throw duplicate();
  let room;
  try {
    room = (await query(
      `INSERT INTO rooms (id, name, location, capacity, status, bookable_start, bookable_end, facilities)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [`room_${randomUUID().slice(0, 8)}`, name, body.location.trim(), body.capacity, status, hours.start, hours.end, [...new Set(facilities.map(f => f.trim()))]]
    )).rows[0];
  } catch (err) {
    if (err.code === '23505') throw duplicate();
    throw err;
  }
  res.status(201).json({ success: true, data: roomDetail(room, []) });
}

module.exports = { listRooms, getRoom, getAvailability, createRoom, roomSummary };
