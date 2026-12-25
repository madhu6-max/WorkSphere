const express = require('express');
const trustController = require('./trustController');
const { requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const combined = require('./combinedVerificationController');
const router = express.Router();

const trustWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  bucket: 'trust-write',
});

// All Trust & Safety operations require an authenticated Supabase session
router.use(requireAuth);

// Verification requirements, requests & history
router.get('/verification-requirements', trustController.getVerificationRequirements);
router.post('/verification-requirements/evaluate', trustController.evaluateJobVerification);
router.get('/verifications/me', trustController.listMyVerifications);
router.post('/verifications', trustWriteLimiter, trustController.submitVerificationRequest);
router.post(
  '/verifications/:id/document',
  trustWriteLimiter,
  trustController.attachVerificationDocument
);
router.get(
  '/verifications/:id/document-url',
  trustController.getMyVerificationDocumentUrl
);

// Three-level recruiter verification workflow
router.get(
  '/recruiter-verification/status',
  trustController.getRecruiterVerificationWorkspace
);
router.post(
  '/recruiter-verification/submit',
  trustWriteLimiter,
  (_req,res) => res.status(410).json({success:false,message:'Use one combined recruiter application.'})
);
router.post(
  '/recruiter-verification/:id/evidence',
  trustWriteLimiter,
  trustController.attachRecruiterVerificationEvidence
);

router.post('/recruiter-verification/combined', trustWriteLimiter, combined.start);
router.post('/recruiter-verification/:id/complete', trustWriteLimiter, combined.complete);
router.post('/recruiter-verification/:id/cancel', trustWriteLimiter, combined.cancel);

// Mutual block enforcement & management
router.get('/blocks/status/:targetUserId', trustController.getBlockStatus);
router.post('/blocks', trustWriteLimiter, trustController.createBlock);
router.delete('/blocks/:targetUserId', trustWriteLimiter, trustController.removeBlock);

// Job & user safety reporting
router.post('/reports', trustWriteLimiter, trustController.submitSafetyReport);

// Job risk & duplicate detection (recruiter owner or admin)
router.get('/my-jobs-safety', trustController.listMyJobsSafety);
router.post('/jobs/:jobId/analyze', trustWriteLimiter, trustController.analyzeJobSafety);

// Moderation appeals & contextual status
router.get('/moderation-context', trustController.getMyModerationContext);
router.get('/appeals/me', trustController.listMyAppeals);
router.post('/appeals', trustWriteLimiter, trustController.submitModerationAppeal);

// Employment disputes
router.get('/disputes/me', trustController.listMyDisputes);
router.post('/disputes', trustWriteLimiter, trustController.submitEmploymentDispute);
router.post(
  '/disputes/:id/withdraw',
  trustWriteLimiter,
  trustController.withdrawEmploymentDispute
);

module.exports = router;
