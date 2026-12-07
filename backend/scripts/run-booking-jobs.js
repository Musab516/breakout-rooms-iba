// Runs the expiry/completion job once, e.g. before a demo: npm run jobs:run
require('dotenv').config();
const { pool } = require('../src/config/db');
const { runBookingTransitions } = require('../src/services/bookingJobs');

runBookingTransitions()
  .then(r => console.log(`Expired ${r.expired} pending request(s), completed ${r.completed} booking(s).`))
  .catch(err => { console.error(`Booking jobs failed: ${err.message}`); process.exitCode = 1; })
  .finally(() => pool.end());
