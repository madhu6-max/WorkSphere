const express = require('express');
const recruiterJobsController = require('./recruiterJobsController');
const { requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const recruiterWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  bucket: 'recruiter-jobs-write',
});

router.use(requireAuth);

router.get('/verification-eligibility', recruiterJobsController.getVerificationEligibility);
router.post('/', recruiterWriteLimiter, recruiterJobsController.createVerifiedRecruiterJob);
router.patch('/:jobId', recruiterWriteLimiter, recruiterJobsController.updateVerifiedRecruiterJob);
router.patch('/:jobId/status', recruiterWriteLimiter, recruiterJobsController.changeVerifiedRecruiterJobStatus);

module.exports = router;
