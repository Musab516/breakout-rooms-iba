require('dotenv').config();
const { pool } = require('./db');
(async () => {
  if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('REPLACE_')) {
    throw new Error('Configure DATABASE_URL in backend/.env first');
  }
  const { rows } = await pool.query('SELECT current_database() AS database_name, NOW() AS server_time');
  console.log('Database connection OK:', rows[0].database_name);
})().catch(error => { console.error('Database connection failed:', error.message); process.exitCode = 1; })
  .finally(() => pool.end());
