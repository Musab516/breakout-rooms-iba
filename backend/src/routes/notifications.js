const router = require('express').Router();
const ctrl = require('../controllers/notificationsController');
const { authenticate } = require('../middleware/auth');
const { handle } = require('../utils/errors');
router.get('/notifications', authenticate, handle(ctrl.listNotifications));
router.put('/notifications/:notificationId/read', authenticate, handle(ctrl.markRead));
module.exports = router;
