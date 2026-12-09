const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { handle } = require('../utils/errors');
const ctrl = require('../controllers/adminController');

router.get('/admin/overview', authenticate, requireRole('Admin'), handle(ctrl.getOverview));

module.exports = router;
