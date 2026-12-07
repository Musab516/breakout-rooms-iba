const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Pakistan has no daylight saving, so Asia/Karachi is always UTC+05:00.
function toKarachiIso(value) {
  if (value === null || value === undefined) return value;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return value;
  return new Date(ms + KARACHI_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, '+05:00');
}

function karachiDate(instant) {
  return new Date(new Date(instant).getTime() + KARACHI_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function isDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function isTimeString(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function toMinutes(time) {
  const [h, m] = time.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

function hhmm(time) {
  return time ? time.slice(0, 5) : time;
}

// A local Karachi date + HH:MM as an absolute instant.
function karachiInstant(dateStr, time) {
  return new Date(`${dateStr}T${hhmm(time)}:00+05:00`);
}

module.exports = { DAY_MS, toKarachiIso, karachiDate, addDays, isDateString, isTimeString, toMinutes, hhmm, karachiInstant };
