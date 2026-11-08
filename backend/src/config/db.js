const { Pool } = require('pg');
const connectionString = process.env.DATABASE_URL;

// pg recognizes sslmode=require in the connection string. No SSL bypass is used here.
// For strong server authentication use verify-full + Supabase's downloaded CA cert.
const pool = new Pool({
  connectionString,
  max: 5,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000
});

module.exports = { pool, query: (...args) => pool.query(...args) };
