const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const TODAY = '2026-10-05';
const D = '2026-10-12';

async function setup() {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const a1 = await ctx.createUser({ role: 'Admin', name: 'Admin A1', email: 'a1@iba.edu.pk' });
  ctx.setKarachiNow(TODAY, '10:30');
  return { a, a1, student: await ctx.login(a.email), admin: await ctx.login(a1.email) };
}
const put = (path, token, body) => ctx.request('PUT', path, { token, body });
const room = async id => (await ctx.pool.query('SELECT * FROM rooms WHERE id=$1', [id])).rows[0];
const changes = async id => (await ctx.pool.query('SELECT action, changes, changed_by FROM room_changes WHERE room_id=$1 ORDER BY created_at', [id])).rows;

test('TC-25.4: PUT only capacity changes just that field and records who changed what', { skip }, async () => {
  const { a1, admin } = await setup();
  const res = await put('/rooms/room_01', admin, { capacity: 10 });
  assert.equal(res.status, 200);
  assert.deepEqual(
    { name: res.body.data.name, location: res.body.data.location, capacity: res.body.data.capacity, status: res.body.data.status, hours: res.body.data.bookableHours },
    { name: 'Breakout Room 1', location: 'Main Campus', capacity: 10, status: 'Active', hours: { start: '09:00', end: '20:00' } }
  );
  assert.deepEqual(res.body.data.blocks, []);
  assert.deepEqual(await changes('room_01'), [{ action: 'EDITED', changes: { capacity: { from: 8, to: 10 } }, changed_by: a1.id }]);

  const log = await ctx.request('GET', '/rooms/room_01/changes', { token: admin });
  assert.equal(log.status, 200);
  assert.equal(log.body.data[0].changedBy.name, 'Admin A1');
  assert.match(log.body.data[0].createdAt, /\+05:00$/);
});

test('TC-25.5: empty body and invalid fields give 400; unchanged values record nothing', { skip }, async () => {
  const { admin } = await setup();
  const empty = await put('/rooms/room_01', admin, {});
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error.code, 'VALIDATION_ERROR');
  const bad = await put('/rooms/room_01', admin, { name: 'A', capacity: 51, location: '', status: 'Inactive' });
  assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['capacity', 'location', 'name', 'status']);
  assert.equal((await put('/rooms/room_01', admin, { capacity: 8 })).status, 200);
  assert.deepEqual(await changes('room_01'), []);
});

test('rename: trimmed, case-insensitive uniqueness, own name in another case is allowed', { skip }, async () => {
  const { admin } = await setup();
  const dup = await put('/rooms/room_01', admin, { name: 'breakout room 2' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'ROOM_NAME_EXISTS');
  assert.equal((await put('/rooms/room_01', admin, { name: 'BREAKOUT ROOM 1' })).status, 200);
  const res = await put('/rooms/room_01', admin, { name: '  Seminar Pod  ', location: 'Library' });
  assert.equal(res.body.data.name, 'Seminar Pod');
  assert.deepEqual((await changes('room_01')).at(-1).changes, {
    name: { from: 'BREAKOUT ROOM 1', to: 'Seminar Pod' }, location: { from: 'Main Campus', to: 'Library' }
  });
});

test('room management is admin-only and 404s for unknown rooms', { skip }, async () => {
  const { student, admin } = await setup();
  for (const [path, body] of [['/rooms/room_01', { capacity: 3 }], ['/rooms/room_01/deactivate'], ['/rooms/room_01/availability', { blocks: [] }]]) {
    const res = await put(path, student, body);
    assert.equal(res.status, 403, path);
  }
  assert.equal((await ctx.request('GET', '/rooms/room_01/changes', { token: student })).status, 403);
  for (const [path, body] of [['/rooms/nope', { capacity: 3 }], ['/rooms/nope/deactivate'], ['/rooms/nope/availability', { blocks: [] }]]) {
    const res = await put(path, admin, body);
    assert.equal(res.status, 404, path);
    assert.equal(res.body.error.code, 'ROOM_NOT_FOUND');
  }
});

test('TC-26: deactivate warns about approved bookings, hides the room, keeps bookings; reactivate restores it', { skip }, async () => {
  const { a, student, admin } = await setup();
  const future = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '15:00', end: '16:00', status: 'Approved' });
  const past = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: '2026-10-01', start: '10:00', end: '11:00', status: 'Completed' });

  const off = await put('/rooms/room_01/deactivate', admin);
  assert.equal(off.status, 200);
  assert.deepEqual(off.body.data, { id: 'room_01', status: 'Inactive' });
  assert.equal(off.body.warnings.length, 1);
  assert.match(off.body.warnings[0], /Future Approved bookings still exist/);

  const list = await ctx.request('GET', '/rooms', { token: student });
  assert.ok(!list.body.data.some(r => r.id === 'room_01'), 'hidden from students');
  assert.equal((await ctx.request('GET', '/rooms/room_01', { token: student })).status, 404);

  const statuses = (await ctx.pool.query('SELECT id, status FROM bookings ORDER BY date')).rows;
  assert.deepEqual(statuses, [{ id: past, status: 'Completed' }, { id: future, status: 'Approved' }], 'nothing cancelled');
  assert.equal((await ctx.request('GET', '/bookings', { token: student })).body.data.length, 2, 'student still sees their bookings');

  const again = await put('/rooms/room_01/deactivate', admin);
  assert.equal(again.status, 200, 'deactivating twice is harmless');

  const on = await put('/rooms/room_01', admin, { status: 'Active' });
  assert.equal(on.status, 200);
  assert.equal(on.body.data.status, 'Active');
  assert.ok((await ctx.request('GET', '/rooms', { token: student })).body.data.some(r => r.id === 'room_01'));
  assert.deepEqual((await changes('room_01')).map(c => c.action), ['DEACTIVATED', 'REACTIVATED']);
});

test('deactivating a room with no upcoming approved bookings has no warning', { skip }, async () => {
  const { admin } = await setup();
  const res = await put('/rooms/room_02/deactivate', admin);
  assert.equal(res.body.warnings, undefined);
});

test('TC-27: blocks, hours and capacity cannot break an approved booking until it is cancelled', { skip }, async () => {
  const { a, admin } = await setup();
  const approved = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '15:00', end: '16:00', status: 'Approved', attendeeCount: 6 });

  const block = await put('/rooms/room_01/availability', admin, { blocks: [{ date: D, startTime: '15:00', endTime: '17:00', reason: 'Maintenance' }] });
  assert.equal(block.status, 409);
  assert.equal(block.body.error.code, 'ROOM_BLOCK_CONFLICT');

  const close = await put('/rooms/room_01/availability', admin, { bookableHours: { start: '09:00', end: '15:00' } });
  assert.equal(close.status, 409);
  assert.equal(close.body.error.code, 'ROOM_UPDATE_CONFLICT');

  const shrink = await put('/rooms/room_01', admin, { capacity: 5 });
  assert.equal(shrink.status, 409);
  assert.equal(shrink.body.error.code, 'ROOM_UPDATE_CONFLICT');
  assert.equal((await room('room_01')).capacity, 8, 'nothing changed');
  assert.equal(Number((await ctx.pool.query('SELECT COUNT(*) FROM room_blocks')).rows[0].count), 0);

  assert.equal((await put(`/bookings/${approved}/cancel`, admin, { reason: 'Maintenance' })).status, 200);
  const retry = await put('/rooms/room_01/availability', admin, { blocks: [{ date: D, startTime: '15:00', endTime: '17:00', reason: 'Maintenance' }] });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.blocks.length, 1);
  assert.match(retry.body.data.blocks[0].id, /^blk_/);

  const slots = (await ctx.request('GET', `/rooms/room_01/availability?date=${D}`, { token: admin })).body.data.slots;
  assert.equal(slots.find(s => s.start === '15:00').status, 'Blocked');
  assert.equal(slots.find(s => s.start === '16:00').status, 'Blocked');
  assert.equal(slots.find(s => s.start === '17:00').status, 'Available');
});

test('past bookings never block room edits; touching edges are fine', { skip }, async () => {
  const { a, admin } = await setup();
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '09:00', end: '10:00', status: 'Approved', attendeeCount: 8 });
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '14:00', end: '15:00', status: 'Approved' });
  assert.equal((await put('/rooms/room_01', admin, { capacity: 2 })).status, 200, 'the 8-person booking already ended');
  const res = await put('/rooms/room_01/availability', admin, {
    bookableHours: { start: '10:00', end: '18:00' },
    blocks: [{ date: D, startTime: '15:00', endTime: '16:00' }, { date: D, startTime: '13:00', endTime: '14:00' }]
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.bookableHours, { start: '10:00', end: '18:00' });
  assert.deepEqual(res.body.data.blocks.map(b => b.startTime), ['13:00', '15:00'], 'sorted by time');
});

test('blocks list is the complete future list: keep by id, edit, add, and drop what is left out', { skip }, async () => {
  const { admin } = await setup();
  const first = await put('/rooms/room_01/availability', admin, { blocks: [
    { date: D, startTime: '10:00', endTime: '11:00', reason: 'Cleaning' },
    { date: '2026-10-13', startTime: '12:00', endTime: '13:00' }
  ] });
  const [b1, b2] = first.body.data.blocks;
  await ctx.createBlock('room_01', '2026-10-01', '10:00', '11:00', 'Past closure');

  const res = await put('/rooms/room_01/availability', admin, { blocks: [
    { id: b1.id, date: D, startTime: '10:00', endTime: '12:00', reason: 'Deep cleaning' },
    { date: '2026-10-14', startTime: '09:00', endTime: '10:00', reason: 'Exam' }
  ] });
  assert.equal(res.status, 200);
  const blocks = res.body.data.blocks;
  assert.deepEqual(blocks.map(b => [b.date, b.startTime, b.endTime, b.reason]), [
    [D, '10:00', '12:00', 'Deep cleaning'], ['2026-10-14', '09:00', '10:00', 'Exam']
  ]);
  assert.equal(blocks[0].id, b1.id, 'edited block keeps its id');
  assert.ok(!blocks.some(b => b.id === b2.id), 'left-out block removed');
  assert.equal(Number((await ctx.pool.query("SELECT COUNT(*) FROM room_blocks WHERE date='2026-10-01'")).rows[0].count), 1, 'past blocks untouched');
  assert.deepEqual((await changes('room_01')).at(-1).changes, { blocks: { added: 1, edited: 1, removed: 1 } });

  const cleared = await put('/rooms/room_01/availability', admin, { blocks: [] });
  assert.deepEqual(cleared.body.data.blocks, []);
});

test('availability validation: overlapping or past blocks, bad times, unknown ids, empty body', { skip }, async () => {
  const { admin } = await setup();
  const cases = [
    [{}, 'body'],
    [{ bookableHours: { start: '18:00', end: '09:00' } }, 'bookableHours'],
    [{ bookableHours: { start: '09:30', end: '18:00' } }, 'bookableHours'],
    [{ blocks: [{ date: '2026-10-04', startTime: '10:00', endTime: '11:00' }] }, 'blocks[0].date'],
    [{ blocks: [{ date: D, startTime: '10:30', endTime: '11:00' }] }, 'blocks[0].time'],
    [{ blocks: [{ date: D, startTime: '11:00', endTime: '10:00' }] }, 'blocks[0].time'],
    [{ blocks: [{ date: D, startTime: '10:00', endTime: '12:00' }, { date: D, startTime: '11:00', endTime: '13:00' }] }, 'blocks'],
    [{ blocks: 'none' }, 'blocks']
  ];
  for (const [body, field] of cases) {
    const res = await put('/rooms/room_01/availability', admin, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(res.body.error.fields[field], `${JSON.stringify(body)} -> ${JSON.stringify(res.body.error.fields)}`);
  }
  const unknown = await put('/rooms/room_01/availability', admin, { blocks: [{ id: 'blk_nope', date: D, startTime: '10:00', endTime: '11:00' }] });
  assert.equal(unknown.status, 400);
  assert.match(unknown.body.error.fields.blocks, /does not belong/);
  assert.equal((await put('/rooms/room_01/availability', admin, { blocks: [{ date: D, startTime: '10:00', endTime: '11:00' }, { date: D, startTime: '11:00', endTime: '12:00' }] })).status, 200, 'touching closures are fine');
});

test('new hours apply to availability and later requests', { skip }, async () => {
  const { student, admin } = await setup();
  await put('/rooms/room_02/availability', admin, { bookableHours: { start: '10:00', end: '12:00' } });
  const slots = (await ctx.request('GET', `/rooms/room_02/availability?date=${D}`, { token: student })).body.data.slots;
  assert.deepEqual(slots.map(s => s.start), ['10:00', '11:00']);
  const res = await ctx.request('POST', '/bookings', { token: student, body: { roomId: 'room_02', date: D, startTime: '12:00', endTime: '13:00', purpose: 'Study' } });
  assert.equal(res.body.error.code, 'OUTSIDE_BOOKABLE_HOURS');
});
