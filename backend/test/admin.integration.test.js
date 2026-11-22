const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { createAdmin } = require('../scripts/create-admin');

const ctx = useIntegrationServer();
const { skip } = ctx;
const A1 = { name: 'Facilities Admin', email: 'Rooms.Admin@iba.edu.pk', password: 'Adm1nPassword' };

test('create-admin makes an Admin with no ERP that can log in (TC-06.2)', { skip }, async () => {
  const r = await createAdmin(ctx.pool, A1);
  assert.equal(r.action, 'created');
  assert.match(r.id, /^adm_/);

  const res = await ctx.request('POST', '/login', { body: { email: 'rooms.admin@iba.edu.pk', password: A1.password } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.user.role, 'Admin');
  assert.equal(res.body.data.expiresIn, 3600);

  const me = await ctx.request('GET', '/me', { token: res.body.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.role, 'Admin');
  assert.equal(me.body.data.erp, null);
  assert.equal(me.body.data.email, 'rooms.admin@iba.edu.pk');
});

test('admin email does not need to be an IBA student address or verified', { skip }, async () => {
  await ctx.createUser({ role: 'Admin', email: 'ops@example.com', verified: false });
  const res = await ctx.request('POST', '/login', { body: { email: 'ops@example.com', password: 'Str0ngPass1' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.user.role, 'Admin');
});

test('running create-admin again resets the password instead of duplicating', { skip }, async () => {
  await createAdmin(ctx.pool, A1);
  const r = await createAdmin(ctx.pool, { ...A1, password: 'N3wAdminPass' });
  assert.equal(r.action, 'updated');
  assert.equal((await ctx.pool.query("SELECT COUNT(*)::int AS n FROM users WHERE role='Admin'")).rows[0].n, 1);
  assert.equal((await ctx.request('POST', '/login', { body: { email: A1.email, password: A1.password } })).status, 401);
  assert.equal((await ctx.request('POST', '/login', { body: { email: A1.email, password: 'N3wAdminPass' } })).status, 200);
});

test('create-admin refuses a student email and weak input', { skip }, async () => {
  await ctx.createUser({ email: 's@khi.iba.edu.pk', erp: '30001' });
  await assert.rejects(createAdmin(ctx.pool, { ...A1, email: 's@khi.iba.edu.pk' }), /belongs to a student/);
  await assert.rejects(createAdmin(ctx.pool, { ...A1, password: 'weakpass' }), /ADMIN_PASSWORD/);
  await assert.rejects(createAdmin(ctx.pool, { ...A1, email: 'nope' }), /ADMIN_EMAIL/);
  await assert.rejects(createAdmin(ctx.pool, { ...A1, name: undefined }), /ADMIN_NAME/);
  const { rows } = await ctx.pool.query("SELECT role FROM users WHERE email='s@khi.iba.edu.pk'");
  assert.equal(rows[0].role, 'Student');
});
