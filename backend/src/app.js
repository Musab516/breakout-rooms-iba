const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const health = require('./routes/health');
const auth = require('./routes/auth');
const { failure } = require('./utils/api');

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:5173', exposedHeaders: ['Retry-After'] }));
app.use(express.json({ limit: '20kb' }));
app.use('/api/v1', health);
app.use('/api/v1', rateLimit({ windowMs: 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false }), auth);
app.use((req, res) => failure(res, 404, 'NOT_FOUND', 'Endpoint not found.'));
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return failure(res, 400, 'VALIDATION_ERROR', 'Malformed JSON.');
  console.error('Request error:', err.message);
  return failure(res, 500, 'INTERNAL_ERROR', 'Unexpected server error.');
});
module.exports = app;
