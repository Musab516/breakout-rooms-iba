const router = require('express').Router();
const { query } = require('../config/db');
router.get('/health', (req, res) => res.json({ success: true, data: { status: 'ok', service: 'breakout-rooms-iba-api', version: 'v1' } }));
router.get('/db-health', async (req, res, next) => {
  try { await query('SELECT 1'); res.json({ success: true, data: { database: 'connected' } }); }
  catch (err) { res.status(503).json({ success: false, error: { code: 'DATABASE_UNAVAILABLE', message: 'Database connection unavailable.' } }); }
});
module.exports = router;
