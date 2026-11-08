const router = require('express').Router();
const ctrl = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
router.post('/register', ctrl.register);
router.post('/verify-email', ctrl.verifyEmail);
router.post('/resend-verification', ctrl.resendVerification);
router.post('/login', ctrl.login);
router.get('/me', authenticate, ctrl.me);
module.exports = router;
