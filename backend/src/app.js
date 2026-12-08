const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const health = require('./routes/health');
const auth = require('./routes/auth');
const rooms = require('./routes/rooms');
const bookings = require('./routes/bookings');
const notifications = require('./routes/notifications');
const jobs = require('./routes/jobs');
const admin = require('./routes/admin');
const { failure } = require('./utils/api');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:5173', exposedHeaders: ['Retry-After'] }));
app.use(express.json({ limit: '20kb' }));
app.use('/api/v1', health, jobs);
// D4: 100 requests/minute per signed-in user, or per IP for public auth routes.
function rateLimitKey(req) {
  const token = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '')?.[1];
  if (token) {
    try { return `user:${jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }).sub}`; } catch { /* fall back to IP */ }
  }
  return `ip:${req.ip}`;
}
const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_PER_MINUTE) || 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  handler: (req, res) => failure(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.')
});
if (process.env.BOOKING_JOBS === 'on-request' || process.env.VERCEL === '1') {
  const { runJobsIfDue } = require('./services/bookingJobs');
  app.use('/api/v1', (req, res, next) => { runJobsIfDue().then(() => next(), next); });
}
app.use('/api/v1', limiter, auth, rooms, bookings, notifications, admin);
app.use((req, res) => failure(res, 404, 'NOT_FOUND', 'Endpoint not found.'));
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return failure(res, 400, 'VALIDATION_ERROR', 'Malformed JSON.');
  console.error('Request error:', err.message);
  return failure(res, 500, 'INTERNAL_ERROR', 'Unexpected server error.');
});
module.exports = app;
