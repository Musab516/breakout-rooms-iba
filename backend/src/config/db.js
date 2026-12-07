const { Pool, types } = require('pg');

// Return DATE columns as 'YYYY-MM-DD' strings. The default turns them into JS Dates in the
// server's local timezone, which shifts booking dates on servers that aren't on UTC+05:00.
types.setTypeParser(1082, value => value);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Keep this low on serverless hosts: every instance opens its own pool.
  max: Number(process.env.DB_POOL_MAX) || 5,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000
});

async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query: (...args) => pool.query(...args), transaction };
