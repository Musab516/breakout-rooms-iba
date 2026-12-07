const { toMinutes } = require('../utils/time');

const BOOKING_WINDOW_DAYS = 14;
const CANCELLATION_CUTOFF_MINUTES = 60;
const MIN_DURATION_MINUTES = 60;
const MAX_DURATION_MINUTES = 180;

// Half-open ranges [start, end): touching ranges do not overlap (D4 15.1, D5 UT-01..03).
function overlaps(startA, endA, startB, endB) {
  return toMinutes(startA) < toMinutes(endB) && toMinutes(endA) > toMinutes(startB);
}

// On the hour, end after start, 1-3 hours (D4 BR3).
function isValidTimeRange(start, end) {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s % 60 !== 0 || e % 60 !== 0) return false;
  const duration = e - s;
  return duration >= MIN_DURATION_MINUTES && duration <= MAX_DURATION_MINUTES;
}

// D4 14.1. ctx: { by: 'Student'|'Admin'|'System', now, startAt, endAt }
const TRANSITIONS = {
  approve: { from: ['Pending'], to: 'Approved', by: ['Admin'] },
  reject: { from: ['Pending'], to: 'Rejected', by: ['Admin'] },
  expire: { from: ['Pending'], to: 'Rejected', by: ['System'], when: ctx => ctx.now >= ctx.startAt },
  cancel: { from: ['Pending', 'Approved'], to: 'Cancelled', by: ['Student', 'Admin'] },
  complete: { from: ['Approved'], to: 'Completed', by: ['System'], when: ctx => ctx.now >= ctx.endAt }
};

function transition(from, action, ctx = {}) {
  const rule = TRANSITIONS[action];
  const allowed = rule
    && rule.from.includes(from)
    && rule.by.includes(ctx.by)
    && (!rule.when || rule.when(ctx));
  return allowed ? { ok: true, to: rule.to } : { ok: false, code: 'INVALID_STATUS_TRANSITION' };
}

module.exports = {
  BOOKING_WINDOW_DAYS, CANCELLATION_CUTOFF_MINUTES, overlaps, isValidTimeRange, transition
};
