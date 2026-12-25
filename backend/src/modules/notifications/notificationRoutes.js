const express = require('express');
const notificationController = require('./notificationController');
const { requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const notifWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  bucket: 'notifications-write',
});

router.use(requireAuth);

router.get('/capabilities', notificationController.getCapabilities);
router.post('/push/device', notifWriteLimiter, notificationController.registerPushDevice);
router.delete('/push/device', notifWriteLimiter, notificationController.removePushDevice);
router.post(
  '/jobs/:jobId/dispatch',
  notifWriteLimiter,
  notificationController.dispatchJobNotifications
);

module.exports = router;
