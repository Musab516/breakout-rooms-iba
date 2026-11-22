const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { cleanEmail, isEmail, validName, validPassword } = require('../src/utils/validators');

async function createAdmin(pool, { name, email, password }) {
  const cleaned = cleanEmail(email);
  if (!validName(name)) throw new Error('ADMIN_NAME must be 2-100 characters.');
  if (!isEmail(cleaned)) throw new Error('ADMIN_EMAIL must be a valid email address.');
  if (!validPassword(password)) throw new Error('ADMIN_PASSWORD must be 8-64 characters with an uppercase letter, a lowercase letter and a digit.');

  const hash = await bcrypt.hash(password, 12);
  const existing = await pool.query('SELECT id, role FROM users WHERE email=$1', [cleaned]);
  if (existing.rows[0]?.role === 'Student') throw new Error(`${cleaned} belongs to a student account. Use a different email for the admin.`);
  if (existing.rows[0]) {
    await pool.query('UPDATE users SET name=$2, password_hash=$3 WHERE id=$1', [existing.rows[0].id, name.trim(), hash]);
    return { id: existing.rows[0].id, email: cleaned, action: 'updated' };
  }
  const id = `adm_${randomUUID()}`;
  await pool.query(
    `INSERT INTO users (id, name, email, erp, password_hash, role, email_verified)
     VALUES ($1, $2, $3, NULL, $4, 'Admin', true)`,
    [id, name.trim(), cleaned, hash]
  );
  return { id, email: cleaned, action: 'created' };
}

module.exports = { createAdmin };

if (require.main === module) {
  require('dotenv').config();
  const { pool } = require('../src/config/db');
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  createAdmin(pool, { name: ADMIN_NAME, email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
    .then(r => console.log(`Admin ${r.action}: ${r.email} (${r.id})`))
    .catch(err => { console.error(`Could not create admin: ${err.message}`); process.exitCode = 1; })
    .finally(() => pool.end());
}
