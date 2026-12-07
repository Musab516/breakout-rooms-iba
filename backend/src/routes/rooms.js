const router = require('express').Router();
const ctrl = require('../controllers/roomsController');
const { authenticate, requireRole } = require('../middleware/auth');
const { handle } = require('../utils/errors');
router.get('/rooms', authenticate, handle(ctrl.listRooms));
router.post('/rooms', authenticate, requireRole('Admin'), handle(ctrl.createRoom));
router.get('/rooms/:roomId', authenticate, handle(ctrl.getRoom));
router.get('/rooms/:roomId/availability', authenticate, handle(ctrl.getAvailability));
module.exports = router;
