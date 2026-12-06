const test = require('node:test');
const assert = require('node:assert/strict');
const { overlaps, isValidTimeRange, transition } = require('../src/domain/bookingRules');

test('UT-01: touching ranges [14:00,15:00) and [15:00,16:00) do not overlap', () => {
  assert.equal(overlaps('15:00', '16:00', '14:00', '15:00'), false);
  assert.equal(overlaps('14:00', '15:00', '15:00', '16:00'), false);
});

test('UT-02: a containing range overlaps', () => {
  assert.equal(overlaps('14:00', '17:00', '15:00', '16:00'), true);
  assert.equal(overlaps('15:00', '16:00', '14:00', '17:00'), true);
});

test('UT-03: identical ranges overlap', () => {
  assert.equal(overlaps('15:00', '16:00', '15:00', '16:00'), true);
});

test('UT-04: allowed and rejected state transitions', () => {
  const start = new Date('2026-10-12T14:00:00+05:00');
  const end = new Date('2026-10-12T15:00:00+05:00');
  const after = new Date('2026-10-12T15:00:01+05:00');
  const before = new Date('2026-10-12T13:00:00+05:00');

  assert.deepEqual(transition('Pending', 'approve', { by: 'Admin' }), { ok: true, to: 'Approved' });
  assert.deepEqual(transition('Pending', 'reject', { by: 'Admin' }), { ok: true, to: 'Rejected' });
  assert.deepEqual(transition('Approved', 'complete', { by: 'System', now: after, endAt: end }), { ok: true, to: 'Completed' });

  const rejected = { ok: false, code: 'INVALID_STATUS_TRANSITION' };
  assert.deepEqual(transition('Approved', 'approve', { by: 'Admin' }), rejected);
  assert.deepEqual(transition('Rejected', 'approve', { by: 'Admin' }), rejected);
  assert.deepEqual(transition('Cancelled', 'approve', { by: 'Admin' }), rejected);

  // Right transition, wrong context.
  assert.deepEqual(transition('Pending', 'approve', { by: 'Student' }), rejected);
  assert.deepEqual(transition('Approved', 'complete', { by: 'System', now: before, endAt: end }), rejected);
  assert.deepEqual(transition('Pending', 'expire', { by: 'System', now: before, startAt: start }), rejected);
  assert.deepEqual(transition('Pending', 'expire', { by: 'System', now: start, startAt: start }), { ok: true, to: 'Rejected' });
  for (const from of ['Rejected', 'Cancelled', 'Completed']) {
    assert.deepEqual(transition(from, 'cancel', { by: 'Student' }), rejected, `${from} is final`);
  }
});

test('time range: on the hour, 1 to 3 hours', () => {
  assert.equal(isValidTimeRange('14:00', '15:00'), true);
  assert.equal(isValidTimeRange('14:00', '17:00'), true);
  assert.equal(isValidTimeRange('14:30', '15:30'), false);
  assert.equal(isValidTimeRange('15:00', '14:00'), false);
  assert.equal(isValidTimeRange('14:00', '18:00'), false);
  assert.equal(isValidTimeRange('14:00', '14:00'), false);
});
