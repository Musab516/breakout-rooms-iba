const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../src/utils/validators');

test('accepts IBA student email and rejects non-IBA domains', () => {
  assert.equal(v.isIbaEmail('student@khi.iba.edu.pk'), true);
  assert.equal(v.isIbaEmail('student@gmail.com'), false);
  assert.equal(v.isIbaEmail('student@fakekhi.iba.edu.pk'), false);
});
test('ERP must be exactly five digits (including leading zeros)', () => {
  assert.equal(v.validErp('03156'), true);
  assert.equal(v.validErp('3156'), false);
  assert.equal(v.validErp('a3156'), false);
});
test('password requires length, upper, lower and digit', () => {
  assert.equal(v.validPassword('Str0ngPass1'), true);
  assert.equal(v.validPassword('password'), false);
  assert.equal(v.validPassword('ONLYUPPER123'), false);
});
test('verification code must be six numeric digits', () => {
  assert.equal(v.validCode('009271'), true);
  assert.equal(v.validCode('9271'), false);
});
