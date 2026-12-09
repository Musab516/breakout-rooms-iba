// Asia/Karachi is always UTC+05:00 (no daylight saving).
const OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function karachiToday(now = new Date()) {
  return new Date(now.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function karachiInstant(date, time) {
  return new Date(`${date}T${time}:00+05:00`);
}

export function formatDate(date, options = {}) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...options
  });
}

export function formatKarachiTimestamp(iso, options = {}) {
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', ...options });
}

export function hourLabel(time) {
  const h = Number(time.slice(0, 2));
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 === 0 ? 12 : h % 12}${suffix}`;
}

export const BOOKING_WINDOW_DAYS = 14;
