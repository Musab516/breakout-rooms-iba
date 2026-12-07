const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const valid = { name: 'Breakout Room 4', location: 'Library, Level 2', capacity: 6, bookableHours: { start: '09:00', end: '18:00' } };

async function setup() {
  await seedRooms(ctx.pool);
  await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  await ctx.createUser({ role: 'Admin', email: 'a1@iba.edu.pk' });
  return { student: await ctx.login('a@khi.iba.edu.pk'), admin: await ctx.login('a1@iba.edu.pk') };
}
const create = (token, body) => ctx.request('POST', '/rooms', { token, body });

test('TC-25.1: admin adds a room; it is Active, listed and bookable', { skip }, async () => {
  const { admin, student } = await setup();
  const res = await create(admin, { ...valid, name: '  Breakout Room 4  ', facilities: ['Whiteboard', 'TV', 'Whiteboard'] });
  assert.equal(res.status, 201);
  const room = res.body.data;
  assert.match(room.id, /^room_/);
  assert.deepEqual({ ...room, id: undefined }, {
    id: undefined, name: 'Breakout Room 4', location: 'Library, Level 2', capacity: 6, status: 'Active',
    bookableHours: { start: '09:00', end: '18:00' }, facilities: ['Whiteboard', 'TV'], blocks: []
  });
  const names = (await ctx.request('GET', '/rooms', { token: student })).body.data.map(r => r.name);
  assert.ok(names.includes('Breakout Room 4'));
  ctx.setKarachiNow('2026-10-05', '10:30');
  const avail = await ctx.request('GET', `/rooms/${room.id}/availability?date=2026-10-06`, { token: student });
  assert.equal(avail.status, 200);
  assert.deepEqual(avail.body.data.slots.map(x => x.start), ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00']);
  const booked = await ctx.request('POST', '/bookings', { token: student, body: { roomId: room.id, date: '2026-10-06', startTime: '17:00', endTime: '18:00', purpose: 'First use' } });
  assert.equal(booked.status, 201, 'students can request the new room');
});

test('rooms can start Inactive and then stay hidden from students', { skip }, async () => {
  const { admin, student } = await setup();
  const res = await create(admin, { ...valid, status: 'Inactive' });
  assert.equal(res.body.data.status, 'Inactive');
  assert.equal((await ctx.request('GET', `/rooms/${res.body.data.id}`, { token: student })).status, 404);
});

test('TC-25.2: duplicate name (any letter case) gives 409 ROOM_NAME_EXISTS', { skip }, async () => {
  const { admin } = await setup();
  for (const name of ['Breakout Room 1', 'breakout ROOM 1']) {
    const res = await create(admin, { ...valid, name });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ROOM_NAME_EXISTS');
    assert.ok(res.body.error.fields.name);
  }
  assert.equal(Number((await ctx.pool.query('SELECT COUNT(*) FROM rooms')).rows[0].count), 3);
});

test('TC-25.3: invalid input gives 400 with the field named', { skip }, async () => {
  const { admin } = await setup();
  const cases = [
    [{ capacity: 51 }, 'capacity'], [{ capacity: 0 }, 'capacity'], [{ capacity: '6' }, 'capacity'],
    [{ name: 'A' }, 'name'], [{ name: undefined }, 'name'], [{ location: ' ' }, 'location'],
    [{ bookableHours: { start: '09:30', end: '18:00' } }, 'bookableHours'],
    [{ bookableHours: { start: '18:00', end: '09:00' } }, 'bookableHours'],
    [{ bookableHours: undefined }, 'bookableHours'],
    [{ status: 'Closed' }, 'status'], [{ facilities: 'Whiteboard' }, 'facilities']
  ];
  for (const [override, field] of cases) {
    const res = await create(admin, { ...valid, ...override });
    assert.equal(res.status, 400, JSON.stringify(override));
    assert.deepEqual(Object.keys(res.body.error.fields), [field], JSON.stringify(override));
  }
  const empty = await create(admin, {});
  assert.deepEqual(Object.keys(empty.body.error.fields).sort(), ['bookableHours', 'capacity', 'location', 'name']);
});

test('students cannot add rooms', { skip }, async () => {
  const { student } = await setup();
  const res = await create(student, valid);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN_ROLE');
});
