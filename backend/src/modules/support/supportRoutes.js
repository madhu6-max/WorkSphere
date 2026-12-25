const express = require('express');
const supportController = require('./supportController');
const { requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const supportWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
  bucket: 'support-write',
});

router.use(requireAuth);

router.get('/me', supportController.listMySupportRequests);
router.post('/', supportWriteLimiter, supportController.submitSupportRequest);

module.exports = router;
