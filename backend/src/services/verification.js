const crypto = require('node:crypto');
function createCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }
function codeDigest(userId, code) {
  return crypto.createHmac('sha256', process.env.OTP_PEPPER).update(`${userId}:${code}`).digest('hex');
}
function matchesCode(actual, expectedHex) {
  if (typeof expectedHex !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedHex)) return false;
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expectedHex, 'hex'));
}
module.exports = { createCode, codeDigest, matchesCode };
