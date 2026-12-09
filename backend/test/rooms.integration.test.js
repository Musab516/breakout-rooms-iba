const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const D = '2026-10-12';

async function setup() {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  await ctx.createUser({ role: 'Admin', name: 'Admin A1', email: 'a1@iba.edu.pk' });
  ctx.setKarachiNow('2026-10-05', '10:30');
  return { a, student: await ctx.login('a@khi.iba.edu.pk'), admin: await ctx.login('a1@iba.edu.pk') };
}
const get = (path, token) => ctx.request('GET', path, { token });

test('TC-09: student lists Active rooms only, filters by capacity, cannot ask for other statuses or see Room 3', { skip }, async () => {
  const { student } = await setup();
  const all = await get('/rooms', student);
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.data.map(r => r.name), ['Breakout Room 1', 'Breakout Room 2']);
  assert.deepEqual(all.body.pagination, { total: 2, page: 1, limit: 20, totalPages: 1 });
  assert.deepEqual(Object.keys(all.body.data[0]).sort(), ['capacity', 'facilities', 'id', 'location', 'name', 'status']);

  const big = await get('/rooms?minCapacity=6', student);
  assert.deepEqual(big.body.data.map(r => r.name), ['Breakout Room 1']);

  for (const status of ['All', 'Inactive']) {
    const res = await get(`/rooms?status=${status}`, student);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN_ROLE');
  }

  const hidden = await get('/rooms/room_03', student);
  assert.equal(hidden.status, 404);
  assert.equal(hidden.body.error.code, 'ROOM_NOT_FOUND');
});

test('TC-10: admin lists all rooms and sees hours and future blocks in details', { skip }, async () => {
  const { admin } = await setup();
  await ctx.createBlock('room_01', D, '17:00', '19:00', 'Maintenance');
  await ctx.createBlock('room_01', '2026-10-01', '10:00', '11:00', 'Old block');

  const all = await get('/rooms?status=All', admin);
  assert.equal(all.status, 200);
  assert.equal(all.body.data.length, 3);
  assert.equal((await get('/rooms?status=Inactive', admin)).body.data[0].name, 'Breakout Room 3');

  const detail = await get('/rooms/room_01', admin);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.body.data.bookableHours, { start: '09:00', end: '20:00' });
  assert.equal(detail.body.data.blocks.length, 1, 'past blocks are not listed');
  assert.deepEqual(
    { ...detail.body.data.blocks[0], id: undefined },
    { id: undefined, date: D, startTime: '17:00', endTime: '19:00', reason: 'Maintenance' }
  );
  assert.equal((await get('/rooms/room_03', admin)).status, 200, 'admin can open an inactive room');
});

test('SCRUM-18: student room details include hours and facilities but not admin block notes', { skip }, async () => {
  const { student } = await setup();
  const res = await get('/rooms/room_02', student);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, {
    id: 'room_02', name: 'Breakout Room 2', location: 'Main Campus', capacity: 4, status: 'Active',
    bookableHours: { start: '09:00', end: '17:00' }, facilities: ['Whiteboard']
  });
  assert.equal((await get('/rooms/nope', student)).body.error.code, 'ROOM_NOT_FOUND');
});

test('list filters: location search, sorting, paging and bad parameters', { skip }, async () => {
  const { student, admin } = await setup();
  assert.equal((await get('/rooms?location=main', student)).body.data.length, 2);
  assert.equal((await get('/rooms?location=city', student)).body.data.length, 0);
  assert.deepEqual((await get('/rooms?sort=capacity&order=desc', student)).body.data.map(r => r.capacity), [8, 4]);

  const page2 = await get('/rooms?status=All&limit=2&page=2', admin);
  assert.deepEqual(page2.body.pagination, { total: 3, page: 2, limit: 2, totalPages: 2 });
  assert.equal(page2.body.data.length, 1);

  const bad = await get('/rooms?minCapacity=0&limit=51&sort=price&order=up&page=0', student);
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['limit', 'minCapacity', 'order', 'page', 'sort']);
});

test('TC-11: availability shows booked, blocked and pending counts within bookable hours only', { skip }, async () => {
  const { a, student } = await setup();
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '15:00', end: '16:00', status: 'Approved' });
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '14:00', end: '15:00', status: 'Pending' });
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '11:00', end: '12:00', status: 'Cancelled' });
  await ctx.createBlock('room_01', D, '17:00', '19:00');

  const res = await get(`/rooms/room_01/availability?date=${D}`, student);
  assert.equal(res.status, 200);
  const { slots } = res.body.data;
  const at = start => slots.find(s => s.start === start);
  assert.equal(slots.length, 11, '09:00-20:00 gives 11 hourly slots');
  assert.equal(slots[0].start, '09:00');
  assert.equal(slots.at(-1).end, '20:00');
  assert.deepEqual(at('14:00'), { start: '14:00', end: '15:00', status: 'Available', pendingRequests: 1 });
  assert.equal(at('15:00').status, 'Booked');
  assert.equal(at('17:00').status, 'Blocked');
  assert.equal(at('18:00').status, 'Blocked');
  assert.equal(at('11:00').status, 'Available', 'cancelled bookings do not block');
  assert.equal(at('16:00').status, 'Available');
});

test('TC-12: availability date and room validation', { skip }, async () => {
  const { student } = await setup();
  assert.equal((await get('/rooms/room_01/availability?date=2026-10-19', student)).status, 200, 'exactly 14 days ahead is allowed');
  const far = await get('/rooms/room_01/availability?date=2026-10-20', student);
  assert.equal(far.status, 422);
  assert.equal(far.body.error.code, 'BOOKING_WINDOW_EXCEEDED');
  for (const qs of ['', '?date=12-10-2026', '?date=2026-02-30']) {
    const res = await get(`/rooms/room_01/availability${qs}`, student);
    assert.equal(res.status, 400, qs);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal((await get('/rooms/room_01/availability?date=2026-10-04', student)).body.error.code, 'PAST_DATE');
  assert.equal((await get('/rooms/room_03/availability?date=2026-10-06', student)).body.error.code, 'ROOM_NOT_FOUND');
});

test('room routes require a signed-in user', { skip }, async () => {
  assert.equal((await get('/rooms')).status, 401);
  assert.equal((await get('/rooms/room_01/availability?date=2026-10-06')).status, 401);
});
