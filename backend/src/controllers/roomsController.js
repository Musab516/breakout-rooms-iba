const { randomUUID } = require('node:crypto');
const { query, transaction } = require('../config/db');
const clock = require('../utils/clock');
const { ApiError, validationError } = require('../utils/errors');
const { parseIntParam, parseList, pagination } = require('../utils/listQuery');
const { addDays, hhmm, isDateString, isTimeString, karachiDate, karachiInstant, toKarachiIso, toMinutes } = require('../utils/time');
const { BOOKING_WINDOW_DAYS, overlaps } = require('../domain/bookingRules');

const ROOM_SORTS = { name: 'name', capacity: 'capacity', location: 'location' };

function roomSummary(r) {
  return { id: r.id, name: r.name, location: r.location, capacity: r.capacity, status: r.status, facilities: r.facilities || [] };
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
  const availabilityDate = q.date;
  const availableOnly = q.availableOnly === 'true';
  const rawFacilities = q.facility === undefined ? [] : (Array.isArray(q.facility) ? q.facility : [q.facility]);
  const facilities = [...new Set(rawFacilities.map(f => typeof f === 'string' ? f.trim() : f))];
  if (!['Active', 'Inactive', 'All'].includes(status)) fields.status = 'status must be Active, Inactive or All.';
  if (q.location !== undefined && (typeof q.location !== 'string' || q.location.length > 100)) fields.location = 'location must be at most 100 characters.';
  const minCapacity = parseIntParam(q.minCapacity, 1, 50);
  if (minCapacity.error) fields.minCapacity = 'minCapacity must be between 1 and 50.';
  if (availabilityDate !== undefined && !isDateString(availabilityDate)) fields.date = 'date must be YYYY-MM-DD.';
  if (q.availableOnly !== undefined && !['true', 'false'].includes(q.availableOnly)) fields.availableOnly = 'availableOnly must be true or false.';
  if (facilities.length > 10 || facilities.some(f => typeof f !== 'string' || f.length < 1 || f.length > 50)) {
    fields.facility = 'Select up to 10 valid facility names.';
  }
  if (availableOnly && !availabilityDate) fields.availableOnly = 'Choose a date before filtering by availability.';
  if (availabilityDate && isDateString(availabilityDate)) {
    const today = karachiDate(clock.now());
    if (availabilityDate < today || availabilityDate > addDays(today, BOOKING_WINDOW_DAYS)) {
      fields.date = `date must be from today through ${addDays(today, BOOKING_WINDOW_DAYS)}.`;
    }
  }
  if (Object.keys(fields).length) throw validationError(fields);
  if (req.user.role !== 'Admin' && status !== 'Active') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Students can only list Active rooms.');

  const where = [];
  const params = [];
  let fromSql = 'rooms r';
  if (availabilityDate) {
    params.push(availabilityDate, clock.now());
    const dateParam = params.length - 1;
    const nowParam = params.length;
    fromSql += ` LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS available_slots,
      COALESCE(array_agg(to_char(slot.start_at, 'HH24:MI') ORDER BY slot.start_at), ARRAY[]::text[]) AS available_times
      FROM generate_series(
        $${dateParam}::date + r.bookable_start,
        $${dateParam}::date + r.bookable_end - INTERVAL '1 hour',
        INTERVAL '1 hour'
      ) AS slot(start_at)
      WHERE (slot.start_at AT TIME ZONE 'Asia/Karachi') > $${nowParam}
        AND NOT EXISTS (
          SELECT 1 FROM room_blocks b
          WHERE b.room_id=r.id AND b.date=$${dateParam}::date
            AND b.start_time < slot.start_at::time + INTERVAL '1 hour'
            AND b.end_time > slot.start_at::time
        )
        AND NOT EXISTS (
          SELECT 1 FROM bookings bk
          WHERE bk.room_id=r.id AND bk.date=$${dateParam}::date AND bk.status='Approved'
            AND bk.start_time < slot.start_at::time + INTERVAL '1 hour'
            AND bk.end_time > slot.start_at::time
        )
    ) availability ON TRUE`;
  }
  if (status !== 'All') { params.push(status); where.push(`r.status = $${params.length}`); }
  if (q.location?.trim()) { params.push(`%${q.location.trim()}%`); where.push(`r.location ILIKE $${params.length}`); }
  if (minCapacity.value) { params.push(minCapacity.value); where.push(`r.capacity >= $${params.length}`); }
  if (facilities.length) { params.push(facilities); where.push(`r.facilities @> $${params.length}::text[]`); }
  if (availableOnly) where.push('availability.available_slots > 0');
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = Number((await query(`SELECT COUNT(*) FROM ${fromSql} ${whereSql}`, params)).rows[0].count);
  const { rows } = await query(
    `SELECT r.*${availabilityDate ? ', availability.available_slots, availability.available_times' : ''} FROM ${fromSql} ${whereSql}
     ORDER BY r.${ROOM_SORTS[list.sort]} ${list.order}, r.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, list.limit, list.offset]
  );
  res.json({
    success: true,
    data: rows.map(r => ({
      ...roomSummary(r),
      ...(availabilityDate ? { availableSlots: r.available_slots, availableTimes: r.available_times } : {})
    })),
    pagination: pagination(total, list.page, list.limit)
  });
}

async function listFacilities(req, res) {
  const activeOnly = req.user.role !== 'Admin';
  const { rows } = await query(
    `SELECT DISTINCT trim(f.name) AS name
     FROM rooms r CROSS JOIN LATERAL unnest(r.facilities) AS f(name)
     ${activeOnly ? "WHERE r.status='Active'" : ''}
     ORDER BY name`
  );
  res.json({ success: true, data: rows.map(r => r.name) });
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

  res.json({ success: true, data: { roomId: room.id, date, slots: availabilitySlots(room, date, blocks.rows, bookings.rows) } });
}

function availabilitySlots(room, date, blocks, bookings) {
  const slots = [];
  for (let m = toMinutes(room.bookable_start); m + 60 <= toMinutes(room.bookable_end); m += 60) {
    const start = `${String(m / 60).padStart(2, '0')}:00`;
    const end = `${String(m / 60 + 1).padStart(2, '0')}:00`;
    const hits = list => list.filter(r => overlaps(start, end, r.start_time, r.end_time));
    let status = 'Available';
    if (hits(blocks).length) status = 'Blocked';
    else if (hits(bookings.filter(b => b.status === 'Approved')).length) status = 'Booked';
    slots.push({ start, end, status, pendingRequests: hits(bookings.filter(b => b.status === 'Pending')).length });
  }
  return slots;
}

async function getCalendar(req, res) {
  const from = req.query.from || karachiDate(clock.now());
  if (!isDateString(from)) throw validationError({ from: 'from must be YYYY-MM-DD.' });
  const now = clock.now();
  const today = karachiDate(now);
  const through = addDays(today, BOOKING_WINDOW_DAYS);
  if (from < today || from > through) {
    throw new ApiError(422, 'BOOKING_WINDOW_EXCEEDED', `from must be between ${today} and ${through}.`);
  }
  const room = await findVisibleRoom(req.params.roomId, req.user);
  const dates = [];
  for (let date = from; date <= through; date = addDays(date, 1)) dates.push(date);
  const [blocks, bookings] = await Promise.all([
    query('SELECT date, start_time, end_time FROM room_blocks WHERE room_id=$1 AND date BETWEEN $2 AND $3', [room.id, from, through]),
    query(`SELECT date, start_time, end_time, status FROM bookings
           WHERE room_id=$1 AND date BETWEEN $2 AND $3 AND status IN ('Approved','Pending')`, [room.id, from, through])
  ]);
  const days = dates.map(date => {
    const slots = availabilitySlots(room, date, blocks.rows.filter(b => b.date === date), bookings.rows.filter(b => b.date === date));
    const availableSlots = slots.filter(s => s.status === 'Available' && karachiInstant(date, s.start) > now).length;
    return { date, availableSlots, slots };
  });
  res.json({ success: true, data: { roomId: room.id, from, through, days } });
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

// ---------- Room management (D4 11.2-11.4) ----------

async function lockRoom(client, roomId) {
  const room = (await client.query('SELECT * FROM rooms WHERE id=$1 FOR UPDATE', [roomId])).rows[0];
  if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
  return room;
}

async function recordChange(client, roomId, adminId, action, changes) {
  await client.query(
    'INSERT INTO room_changes (id, room_id, changed_by, action, changes) VALUES ($1,$2,$3,$4,$5)',
    [`rch_${randomUUID()}`, roomId, adminId, action, JSON.stringify(changes)]
  );
}

// Approved bookings that have not ended yet: these are what room edits must not break (D4 BR10).
const LIVE_APPROVED = `status='Approved' AND (date + end_time) AT TIME ZONE 'Asia/Karachi' > $2`;

async function futureBlocks(client, roomId, today) {
  return (await client.query('SELECT * FROM room_blocks WHERE room_id=$1 AND date >= $2 ORDER BY date, start_time', [roomId, today])).rows;
}

// D4 11.2: partial update of name, location, capacity; status=Active reactivates.
async function updateRoom(req, res) {
  const body = req.body || {};
  const editable = ['name', 'location', 'capacity', 'status', 'facilities'].filter(k => body[k] !== undefined);
  if (!editable.length) throw validationError({ body: 'Send at least one of name, location, capacity, status or facilities.' });
  const fields = {};
  if (body.name !== undefined && !textField(body.name, 2, 100)) fields.name = 'Name must be 2-100 characters.';
  if (body.location !== undefined && !textField(body.location, 2, 100)) fields.location = 'Location must be 2-100 characters.';
  if (body.capacity !== undefined && (!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > 50)) {
    fields.capacity = 'Capacity must be a whole number from 1 to 50.';
  }
  if (body.status !== undefined && body.status !== 'Active') fields.status = 'Only status Active (reactivate) is allowed here; use /deactivate to deactivate.';
  if (body.facilities !== undefined && (!Array.isArray(body.facilities) || body.facilities.length > 20 || !body.facilities.every(f => textField(f, 1, 50)))) {
    fields.facilities = 'Facilities must be a list of up to 20 names, each 1-50 characters.';
  }
  if (Object.keys(fields).length) throw validationError(fields);

  const now = clock.now();
  const room = await transaction(async client => {
    const current = await lockRoom(client, req.params.roomId);
    const next = {
      name: body.name !== undefined ? body.name.trim() : current.name,
      location: body.location !== undefined ? body.location.trim() : current.location,
      capacity: body.capacity ?? current.capacity,
      status: body.status ?? current.status,
      facilities: body.facilities !== undefined ? [...new Set(body.facilities.map(f => f.trim()))] : current.facilities
    };
    if (next.name.toLowerCase() !== current.name.toLowerCase()
      && (await client.query('SELECT 1 FROM rooms WHERE lower(name)=lower($1) AND id<>$2', [next.name, current.id])).rows.length) {
      throw new ApiError(409, 'ROOM_NAME_EXISTS', 'A room with this name already exists.', { name: 'A room with this name already exists.' });
    }
    if (next.capacity < current.capacity) {
      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS n, MAX(attendee_count) AS most FROM bookings WHERE room_id=$1 AND ${LIVE_APPROVED} AND attendee_count > $3`,
        [current.id, now, next.capacity]
      );
      if (rows[0].n) {
        throw new ApiError(409, 'ROOM_UPDATE_CONFLICT',
          `${rows[0].n} upcoming approved booking${rows[0].n > 1 ? 's have' : ' has'} up to ${rows[0].most} attendees. Cancel or resolve ${rows[0].n > 1 ? 'them' : 'it'} before lowering capacity to ${next.capacity}.`);
      }
    }
    const changes = {};
    for (const k of ['name', 'location', 'capacity', 'status', 'facilities']) {
      const changed = k === 'facilities'
        ? JSON.stringify(next[k]) !== JSON.stringify(current[k] || [])
        : next[k] !== current[k];
      if (changed) changes[k] = { from: current[k], to: next[k] };
    }
    if (!Object.keys(changes).length) return current;
    const updated = (await client.query(
      'UPDATE rooms SET name=$2, location=$3, capacity=$4, status=$5, facilities=$6, updated_at=NOW() WHERE id=$1 RETURNING *',
      [current.id, next.name, next.location, next.capacity, next.status, next.facilities]
    )).rows[0];
    const reactivated = changes.status && Object.keys(changes).length === 1;
    await recordChange(client, current.id, req.user.id, reactivated ? 'REACTIVATED' : 'EDITED', changes);
    return updated;
  }).catch(err => {
    if (err.code === '23505') throw new ApiError(409, 'ROOM_NAME_EXISTS', 'A room with this name already exists.', { name: 'A room with this name already exists.' });
    throw err;
  });
  const blocks = await futureBlocks({ query }, room.id, karachiDate(now));
  res.json({ success: true, data: roomDetail(room, blocks) });
}

// D4 11.3: hide the room from students. Existing bookings are kept and not cancelled (BR9).
async function deactivateRoom(req, res) {
  const now = clock.now();
  const result = await transaction(async client => {
    const room = await lockRoom(client, req.params.roomId);
    if (room.status !== 'Inactive') {
      await client.query("UPDATE rooms SET status='Inactive', updated_at=NOW() WHERE id=$1", [room.id]);
      await recordChange(client, room.id, req.user.id, 'DEACTIVATED', { status: { from: room.status, to: 'Inactive' } });
    }
    const live = (await client.query(`SELECT COUNT(*)::int AS n FROM bookings WHERE room_id=$1 AND ${LIVE_APPROVED}`, [room.id, now])).rows[0].n;
    return { id: room.id, live };
  });
  const body = { success: true, data: { id: result.id, status: 'Inactive' } };
  if (result.live) {
    body.warnings = [`Future Approved bookings still exist for this room (${result.live}). Cancel them if the room will not be usable.`];
  }
  res.json(body);
}

// D4 11.4: new hours and/or the complete list of future blocks. Blocks left out are removed.
async function updateAvailability(req, res) {
  const body = req.body || {};
  if (body.bookableHours === undefined && body.blocks === undefined) {
    throw validationError({ body: 'Send bookableHours, blocks, or both.' });
  }
  const now = clock.now();
  const today = karachiDate(now);
  const fields = {};
  const hours = body.bookableHours;
  if (hours !== undefined && (!hours || typeof hours !== 'object' || !isHourTime(hours.start) || !isHourTime(hours.end) || toMinutes(hours.start) >= toMinutes(hours.end))) {
    fields.bookableHours = 'Hours need a start and end on the hour (HH:00), with start before end.';
  }
  const blocks = body.blocks;
  if (blocks !== undefined) {
    if (!Array.isArray(blocks) || blocks.length > 100) {
      fields.blocks = 'blocks must be a list of up to 100 closures.';
    } else {
      blocks.forEach((b, i) => {
        if (!b || typeof b !== 'object') { fields[`blocks[${i}]`] = 'Each closure needs a date, start and end.'; return; }
        if (!isDateString(b.date) || b.date < today) fields[`blocks[${i}].date`] = 'Date must be today or later (YYYY-MM-DD).';
        if (!isHourTime(b.startTime) || !isHourTime(b.endTime) || toMinutes(b.startTime) >= toMinutes(b.endTime)) {
          fields[`blocks[${i}].time`] = 'Start and end must be on the hour (HH:00), with start before end.';
        }
        if (b.reason !== undefined && b.reason !== null && (typeof b.reason !== 'string' || b.reason.trim().length > 200)) {
          fields[`blocks[${i}].reason`] = 'Reason must be at most 200 characters.';
        }
        if (b.id !== undefined && typeof b.id !== 'string') fields[`blocks[${i}].id`] = 'id must be a string.';
      });
      if (!Object.keys(fields).length) {
        const sorted = [...blocks].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
        for (let i = 1; i < sorted.length; i++) {
          const a = sorted[i - 1];
          const b = sorted[i];
          if (a.date === b.date && toMinutes(b.startTime) < toMinutes(a.endTime)) {
            fields.blocks = `Closures on ${b.date} overlap (${a.startTime}-${a.endTime} and ${b.startTime}-${b.endTime}).`;
            break;
          }
        }
        const ids = blocks.filter(b => b.id).map(b => b.id);
        if (new Set(ids).size !== ids.length) fields.blocks = 'The same closure id appears twice.';
      }
    }
  }
  if (Object.keys(fields).length) throw validationError(fields);

  const result = await transaction(async client => {
    const room = await lockRoom(client, req.params.roomId);
    const live = (await client.query(
      `SELECT id, date, start_time, end_time FROM bookings WHERE room_id=$1 AND ${LIVE_APPROVED}`, [room.id, now]
    )).rows;
    const changes = {};

    if (hours !== undefined) {
      const outside = live.filter(b => toMinutes(b.start_time) < toMinutes(hours.start) || toMinutes(b.end_time) > toMinutes(hours.end));
      if (outside.length) {
        const b = outside[0];
        throw new ApiError(409, 'ROOM_UPDATE_CONFLICT',
          `New hours would exclude an approved booking on ${b.date}, ${hhmm(b.start_time)}-${hhmm(b.end_time)}${outside.length > 1 ? ` and ${outside.length - 1} more` : ''}. Cancel or resolve it first.`);
      }
      if (hours.start !== hhmm(room.bookable_start) || hours.end !== hhmm(room.bookable_end)) {
        changes.bookableHours = { from: { start: hhmm(room.bookable_start), end: hhmm(room.bookable_end) }, to: { start: hours.start, end: hours.end } };
        await client.query('UPDATE rooms SET bookable_start=$2, bookable_end=$3, updated_at=NOW() WHERE id=$1', [room.id, hours.start, hours.end]);
      }
    }

    if (blocks !== undefined) {
      const existing = await futureBlocks(client, room.id, today);
      const byId = Object.fromEntries(existing.map(b => [b.id, b]));
      const unknown = blocks.find(b => b.id && !byId[b.id]);
      if (unknown) throw validationError({ blocks: `Closure ${unknown.id} does not belong to this room or is already in the past.` });

      for (const b of blocks) {
        const clash = live.find(x => x.date === b.date && toMinutes(x.start_time) < toMinutes(b.endTime) && toMinutes(x.end_time) > toMinutes(b.startTime));
        if (clash) {
          throw new ApiError(409, 'ROOM_BLOCK_CONFLICT',
            `The closure on ${b.date}, ${b.startTime}-${b.endTime} overlaps an approved booking (${hhmm(clash.start_time)}-${hhmm(clash.end_time)}). Cancel it first.`);
        }
      }

      const keep = new Set(blocks.filter(b => b.id).map(b => b.id));
      const removed = existing.filter(b => !keep.has(b.id));
      if (removed.length) await client.query('DELETE FROM room_blocks WHERE id = ANY($1)', [removed.map(b => b.id)]);
      let added = 0;
      let edited = 0;
      for (const b of blocks) {
        const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : null;
        if (b.id) {
          const old = byId[b.id];
          if (old.date !== b.date || hhmm(old.start_time) !== b.startTime || hhmm(old.end_time) !== b.endTime || (old.reason || null) !== reason) {
            await client.query('UPDATE room_blocks SET date=$2, start_time=$3, end_time=$4, reason=$5 WHERE id=$1', [b.id, b.date, b.startTime, b.endTime, reason]);
            edited++;
          }
        } else {
          await client.query(
            'INSERT INTO room_blocks (id, room_id, date, start_time, end_time, reason) VALUES ($1,$2,$3,$4,$5,$6)',
            [`blk_${randomUUID()}`, room.id, b.date, b.startTime, b.endTime, reason]
          );
          added++;
        }
      }
      if (added || edited || removed.length) changes.blocks = { added, edited, removed: removed.length };
    }

    if (Object.keys(changes).length) await recordChange(client, room.id, req.user.id, 'AVAILABILITY_UPDATED', changes);
    const fresh = (await client.query('SELECT * FROM rooms WHERE id=$1', [room.id])).rows[0];
    return { room: fresh, blocks: await futureBlocks(client, room.id, today) };
  });

  const detail = roomDetail(result.room, result.blocks);
  res.json({ success: true, data: { roomId: detail.id, bookableHours: detail.bookableHours, blocks: detail.blocks } });
}

// Who changed this room, what and when (admin view of the D4 11.2 audit record).
async function getRoomChanges(req, res) {
  const room = (await query('SELECT id FROM rooms WHERE id=$1', [req.params.roomId])).rows[0];
  if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
  const { rows } = await query(
    `SELECT c.*, u.name AS admin_name FROM room_changes c JOIN users u ON u.id = c.changed_by
     WHERE c.room_id=$1 ORDER BY c.created_at DESC, c.id DESC LIMIT 50`, [room.id]
  );
  res.json({
    success: true,
    data: rows.map(c => ({ action: c.action, changes: c.changes, changedBy: { id: c.changed_by, name: c.admin_name }, createdAt: toKarachiIso(c.created_at) }))
  });
}

module.exports = { listRooms, listFacilities, getRoom, getAvailability, getCalendar, createRoom, updateRoom, deactivateRoom, updateAvailability, getRoomChanges, roomSummary };
