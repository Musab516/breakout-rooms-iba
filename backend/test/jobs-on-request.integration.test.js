const test = require('node:test');
const assert = require('node:assert/strict');

process.env.BOOKING_JOBS = 'on-request';
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const TODAY = '2026-10-05';
const status = async id => (await ctx.pool.query('SELECT status FROM bookings WHERE id=$1', [id])).rows[0].status;

test('on serverless hosts the expiry job runs from requests, at most once every 5 minutes', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const first = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '09:00', end: '10:00' });

  ctx.setKarachiNow(TODAY, '12:00');
  const token = await ctx.login(a.email);
  assert.equal(await status(first), 'Rejected', 'the sign-in request triggered the job');

  const second = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '10:00', end: '11:00' });
  ctx.setKarachiNow(TODAY, '12:03');
  await ctx.request('GET', '/rooms', { token });
  assert.equal(await status(second), 'Pending', 'not rerun within 5 minutes');

  ctx.setKarachiNow(TODAY, '12:06');
  await ctx.request('GET', '/rooms', { token });
  assert.equal(await status(second), 'Rejected', 'runs again after 5 minutes');
});

test('daily cron endpoint needs the CRON_SECRET bearer token and runs the job', { skip }, async () => {
  process.env.CRON_SECRET = 'cron-secret-for-tests-1234567890';
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const id = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '09:00', end: '10:00', status: 'Approved' });
  ctx.setKarachiNow(TODAY, '18:00');
  for (const headers of [{}, { Authorization: 'Bearer wrong' }]) {
    const res = await ctx.request('GET', '/jobs/run', { headers });
    assert.equal(res.status, 404);
  }
  const ok = await ctx.request('GET', '/jobs/run', { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.completed, 1);
  assert.equal(await status(id), 'Completed');
  delete process.env.CRON_SECRET;
});
