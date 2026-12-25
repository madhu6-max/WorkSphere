const express = require('express');
const locationController = require('./locationController');
const { requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const locationLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  bucket: 'location-validate',
});

router.use(requireAuth);

router.post('/validate', locationLimiter, locationController.validateLocationInput);

module.exports = router;
