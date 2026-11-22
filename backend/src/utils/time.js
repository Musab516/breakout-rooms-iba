const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000;

// Pakistan has no daylight saving, so Asia/Karachi is always UTC+05:00.
function toKarachiIso(value) {
  if (value === null || value === undefined) return value;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return value;
  return new Date(ms + KARACHI_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, '+05:00');
}

module.exports = { toKarachiIso };
