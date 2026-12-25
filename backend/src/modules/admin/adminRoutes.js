const express = require('express');
const adminController = require('./adminController');
const { requireAdmin, requireAuth } = require('../../middleware/auth');
const { createRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const adminWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 40,
  bucket: 'admin-write',
});

// All admin routes require validated Supabase JWT + ADMIN role in public.user_roles
router.use(requireAuth, requireAdmin);

router.get('/capabilities', adminController.getCapabilities);
router.get('/overview', adminController.getOverview);
router.get('/analytics', adminController.getAnalytics);

router.get('/users', adminController.listUsers);
router.get('/users/:id', adminController.getUserDetail);
router.patch('/users/:id/status', adminWriteLimiter, adminController.updateUserAccountStatus);

router.get('/jobs', adminController.listJobs);
router.patch('/jobs/:id/status', adminWriteLimiter, adminController.updateJobStatus);

router.get('/moderation', adminController.listModerationData);
router.patch('/reports/:id', adminWriteLimiter, adminController.updateReportStatus);
router.patch('/risk-assessments/:id', adminWriteLimiter, adminController.updateRiskReview);
router.patch('/duplicate-checks/:id', adminWriteLimiter, adminController.updateDuplicateReview);

router.get('/verifications', adminController.listVerifications);
router.get('/verifications/:id/history', adminController.getVerificationHistory);
router.get('/verifications/:id/document-url', adminController.getVerificationDocumentUrl);
router.post('/verifications/:id/ai-inspect', adminWriteLimiter, adminController.inspectVerificationWithAi);
router.patch('/verifications/:id', adminWriteLimiter, adminController.updateVerificationDecision);

router.get('/disputes', adminController.listDisputes);
router.patch('/disputes/:id/resolve', adminWriteLimiter, adminController.resolveDispute);

router.get('/appeals', adminController.listAppeals);
router.patch('/appeals/:id', adminWriteLimiter, adminController.updateAppealDecision);

router.get('/translations', adminController.listTranslations);
router.put('/translations/:jobId', adminWriteLimiter, adminController.saveJobTranslation);

router.get('/audit-logs', adminController.listAuditLogs);
router.post(
  '/notifications/reconcile',
  adminWriteLimiter,
  adminController.reconcileFailedJobNotifications
);
router.get('/support-requests', adminController.listSupportRequests);
router.patch(
  '/support-requests/:id',
  adminWriteLimiter,
  adminController.updateSupportRequestStatus
);

module.exports = router;
