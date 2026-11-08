const test = require('node:test');
const assert = require('node:assert/strict');
process.env.OTP_PEPPER = 'testing_only_secret_should_not_be_used_for_real_accounts_123';
const { createCode, codeDigest, matchesCode } = require('../src/services/verification');
test('6-digit verification code including leading zero is possible', () => {
  for (let i=0;i<30;i++) assert.match(createCode(), /^\d{6}$/);
});
test('OTP digest differs by user and rejects a wrong code', () => {
  const a = codeDigest('usr_a', '012345');
  const b = codeDigest('usr_b', '012345');
  assert.notEqual(a, b);
  assert.equal(matchesCode(codeDigest('usr_a', '012345'), a), true);
  assert.equal(matchesCode(codeDigest('usr_a', '123456'), a), false);
});
