const { timingSafeEqual } = require('node:crypto');
const router = require('express').Router();
const { failure } = require('../utils/api');
const { runBookingTransitions } = require('../services/bookingJobs');

function authorised(req) {
  const secret = process.env.CRON_SECRET;
  const given = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '')?.[1];
  if (!secret || !given) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Daily Vercel cron (backend/vercel.json). Runs the booking job and, by querying the database,
// keeps Supabase's free project from pausing after a week of inactivity. Vercel sends CRON_SECRET as a Bearer token.
router.get('/jobs/run', async (req, res, next) => {
  if (!authorised(req)) return failure(res, 404, 'NOT_FOUND', 'Endpoint not found.');
  try {
    res.json({ success: true, data: await runBookingTransitions() });
  } catch (err) { next(err); }
});

module.exports = router;
