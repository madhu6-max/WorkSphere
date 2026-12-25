const express = require('express');
const aiController = require('./aiController');
const { requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const aiLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  bucket: 'ai-api',
});

// All AI endpoints require a valid authenticated Supabase user token
router.use(requireAuth, aiLimiter);

router.get('/status', aiController.getStatus);
router.post('/chat', aiController.chatWithAgent);
router.post('/tts', aiController.synthesizeSpeech);
router.post('/stt', aiController.transcribeSpeech);
router.post('/contact-turn', aiController.answerRecruitmentQuestion);
router.post('/job-draft', aiController.createJobDraft);
router.post('/search-intent', aiController.parseSearchIntent);
router.post('/career-guidance', aiController.getCareerGuidance);
router.post('/application-guidance', aiController.getApplicationGuidance);
router.post('/verification-inspect', aiController.inspectVerificationEvidence);

module.exports = router;
