require('dotenv').config();
const { validateSecrets } = require('./config/env');
const { pool } = require('./config/db');
validateSecrets();
if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('REPLACE_')) {
  console.warn('WARNING: DATABASE_URL is not configured. /health works, but database-backed APIs do not.');
}
const app = require('./app');
const { startBookingJobs } = require('./services/bookingJobs');
const port = Number(process.env.PORT || '5000');
const server = app.listen(port, () => console.log(`Breakout Rooms IBA API running at http://localhost:${port}/api/v1/health`));
// D4 BR13/BR14: expire stale Pending requests and complete finished bookings every 15 minutes.
const jobs = ['off', 'on-request'].includes(process.env.BOOKING_JOBS) ? null : startBookingJobs();
async function close() { if (jobs) clearInterval(jobs); server.close(); await pool.end(); }
process.on('SIGINT', () => close().finally(() => process.exit(0)));
process.on('SIGTERM', () => close().finally(() => process.exit(0)));
