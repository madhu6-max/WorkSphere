import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const ROOT = process.cwd();

function renderWithProviders(contexts, element, { userId = 'proto-worker-test', activeRole = 'JOB_SEEKER', initialEntries = ['/'] } = {}) {
  const authValue = {
    user: { id: userId, email: 'user@worksphere.test' },
    session: { access_token: 'test-token' },
    profile: { id: userId, full_name: 'Test User', country_code: 'US', onboarding_completed_at: '2026-12-01T00:00:00Z' },
    roles: ['JOB_SEEKER', 'RECRUITER'],
    workerProfile: null,
    recruiterProfile: { user_id: userId, recruiter_type: 'BUSINESS', business_name: 'Apex Global', country_code: 'US', verification_status: 'PENDING' },
    hasWorkerRole: true,
    hasRecruiterRole: true,
    isAdmin: false,
    isAuthenticated: true,
    isOnboardingComplete: true,
    hasSelectedWorkspace: true,
    isLoading: false,
    isProfileLoading: false,
    refreshAccountData: async () => {},
  };

  const langValue = {
    language: 'en',
    locale: 'en-US',
    direction: 'ltr',
    t: (_k, fallback) => fallback || _k,
    setLanguage: async () => {},
  };

  const roleValue = {
    activeRole,
    isWorkerMode: activeRole === 'JOB_SEEKER',
    isRecruiterMode: activeRole === 'RECRUITER',
    setActiveRole: () => {},
  };

  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries },
      React.createElement(
        contexts.AuthContext.Provider,
        { value: authValue },
        React.createElement(
          contexts.LanguageContext.Provider,
          { value: langValue },
          React.createElement(
            contexts.RoleContext.Provider,
            { value: roleValue },
            element
          )
        )
      )
    )
  );
}

test('Standalone Trust & Safety / Moderation Appeals page and user navigation entries are completely removed while Admin Console stays protected', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src/pages/trust/TrustSafetyPage.jsx')), false);

  const routesSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/routes/AppRoutes.jsx'), 'utf8');
  assert.equal(routesSrc.includes('/trust-safety'), false);
  assert.equal(routesSrc.includes('TrustSafetyPage'), false);
  assert.match(routesSrc, /\/admin/);

  const navSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/navigation/navigationItems.js'), 'utf8');
  assert.equal(navSrc.includes('/trust-safety'), false);
  assert.equal(navSrc.includes('Trust & Safety'), false);
  assert.match(navSrc, /\/admin\?tab=appeals/);
  assert.match(navSrc, /\/admin\?tab=verifications/);
});

test('RequestReviewPanel uses exact plain-English wording without confusing fields and shows status + admin response', async () => {
  const vite = await createServer({ configFile: 'frontend/vite.config.js', server: { middlewareMode: true }, appType: 'custom' });
  try {
    const [
      { RequestReviewPanel },
      { AuthContext },
      { LanguageContext },
      { RoleContext },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/verification/components/RequestReviewPanel.jsx'),
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
    ]);

    const contexts = { AuthContext, LanguageContext, RoleContext };

    // 1. Job-scoped review form: exact wording, automatic job binding, zero confusing labels
    const jobFormHtml = renderWithProviders(
      contexts,
      React.createElement(RequestReviewPanel, {
        jobId: 'job-123',
        jobTitle: 'Solar Panel Technician',
        decisionSummary: 'Listing paused for rest schedule clarification.',
        appeals: [],
      })
    );

    assert.match(jobFormHtml, /Request a Review/);
    assert.match(jobFormHtml, /We will ask an administrator to check this decision again\./);
    assert.match(jobFormHtml, /Tell us what happened or what you corrected\./);
    assert.match(jobFormHtml, /Explain why you think this decision should be reconsidered\./);
    assert.match(jobFormHtml, /Submit Review Request/);
    assert.match(jobFormHtml, /Solar Panel Technician/);

    // Ensure confusing terms and dropdown choices are completely absent
    assert.equal(jobFormHtml.includes('Appeal Reason'), false);
    assert.equal(jobFormHtml.includes('Appeal Explanation'), false);
    assert.equal(jobFormHtml.includes('Related Job Listing'), false);
    assert.equal(jobFormHtml.includes('General account moderation appeal'), false);

    // 2. Account-scoped review with administrator response shown clearly
    const accountHtml = renderWithProviders(
      contexts,
      React.createElement(RequestReviewPanel, {
        jobId: null,
        decisionSummary: 'Temporary account warning issued.',
        appeals: [
          {
            id: 'app-1',
            job_id: null,
            status: 'REJECTED',
            details: 'Confirmed business contact information.',
            admin_notes: 'Please attach updated registration details in verification.',
            created_at: '2026-12-20T10:00:00Z',
          },
        ],
      })
    );

    assert.match(accountHtml, /Account moderation decision/);
    assert.match(accountHtml, /Not approved/);
    assert.match(accountHtml, /Administrator response/);
    assert.match(accountHtml, /Please attach updated registration details in verification\./);
  } finally {
    await vite.close();
  }
});

test('Users without moderation issues see zero appeal forms while contextual verification adapts globally with simple 5-state labels', async () => {
  const vite = await createServer({ configFile: 'frontend/vite.config.js', server: { middlewareMode: true }, appType: 'custom' });
  try {
    const [
      {
        mapVerificationRecordToSimpleStatus,
        resolveClientAccountRequirements,
        resolveClientJobRequirements,
      },
      { DashboardPage },
      { RecruiterDashboardPage },
      { AdminVerificationsSection },
      { AdminAppealsSection },
      { AuthContext },
      { LanguageContext },
      { RoleContext },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/verification/utils/contextualVerification.js'),
      vite.ssrLoadModule('/src/features/job-seeker/pages/DashboardPage.jsx'),
      vite.ssrLoadModule('/src/features/recruiter/pages/RecruiterDashboardPage.jsx'),
      vite.ssrLoadModule('/src/features/admin/components/AdminVerificationsSection.jsx'),
      vite.ssrLoadModule('/src/features/admin/components/AdminAppealsSection.jsx'),
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
    ]);

    const contexts = { AuthContext, LanguageContext, RoleContext };

    // Simple 5-status mapping
    assert.equal(mapVerificationRecordToSimpleStatus(null).label, 'Not started');
    assert.equal(
      mapVerificationRecordToSimpleStatus({ verification_status: 'PENDING' }).label,
      'Submitted'
    );
    assert.equal(
      mapVerificationRecordToSimpleStatus({
        verification_status: 'PENDING',
        reviewed_at: '2026-12-20T10:00:00Z',
      }).label,
      'Under review'
    );
    assert.equal(
      mapVerificationRecordToSimpleStatus({ verification_status: 'VERIFIED' }).label,
      'Approved'
    );
    assert.equal(
      mapVerificationRecordToSimpleStatus({
        verification_status: 'CHANGES_REQUESTED',
        admin_notes: 'Upload valid certificate',
      }).label,
      'Changes needed'
    );

    // Non-Indian US business does NOT require Indian statutory IDs
    const usBusiness = resolveClientAccountRequirements({
      hasWorkerRole: false,
      hasRecruiterRole: true,
      recruiterType: 'BUSINESS',
      countryCode: 'US',
      jurisdiction: 'Texas',
    });
    const entityReq = usBusiness.requirements.find((r) => r.verificationType === 'COMBINED_RECRUITER_VERIFICATION');
    assert.ok(entityReq.acceptedDocumentTypes.some((d) => /IRS EIN|State Business/i.test(d)));
    assert.equal(entityReq.acceptedDocumentTypes.some((d) => /GSTIN|Aadhaar|PAN/i.test(d)), false);

    // Remote IT company job waives premises & field evidence; Agriculture ONSITE requests farm proof
    const remoteTech = resolveClientJobRequirements({
      recruiterType: 'BUSINESS',
      countryCode: 'GB',
      categoryName: 'Information Technology & Software',
      workMode: 'REMOTE',
    });
    assert.equal(remoteTech.requirements.some((r) => r.verificationType === 'JOB_CATEGORY_EVIDENCE'), false);
    assert.equal(remoteTech.requirements.some((r) => r.code === 'WORKPLACE_PREMISES_CHECK'), false);

    const onsiteAgri = resolveClientJobRequirements({
      recruiterType: 'BUSINESS',
      countryCode: 'US',
      categoryName: 'Agriculture, Farming & Forestry',
      workMode: 'ONSITE',
    });
    const agriCheck = onsiteAgri.requirements.find((r) => r.verificationType === 'JOB_CATEGORY_EVIDENCE');
    assert.ok(agriCheck);
    assert.match(agriCheck.whyRequested, /agricultural work requires proof of land ownership/i);

    // Dashboards for clean users contain ZERO appeal / Request a Review noise
    const workerDashHtml = renderWithProviders(contexts, React.createElement(DashboardPage));
    assert.equal(workerDashHtml.includes('Request a Review'), false);
    assert.equal(workerDashHtml.includes('Submit Appeal'), false);

    const recDashHtml = renderWithProviders(contexts, React.createElement(RecruiterDashboardPage), {
      activeRole: 'RECRUITER',
    });
    assert.equal(recDashHtml.includes('Request a Review'), false);
    assert.equal(recDashHtml.includes('Submit Appeal'), false);

    // Admin components preserve protected moderation & verification actions (advisory AI + Request Corrections)
    const adminVerifSrc = fs.readFileSync(
      path.join(ROOT, 'frontend/src/features/admin/components/AdminVerificationsSection.jsx'),
      'utf8'
    );
    assert.match(adminVerifSrc, /Request Corrections/);
    assert.match(adminVerifSrc, /CHANGES_REQUESTED/);
    assert.match(adminVerifSrc, /runAdminVerificationAiInspect/);
    assert.match(adminVerifSrc, /Advisory only — does not prove official authenticity and never auto-approves/);

    const adminAppealsSrc = fs.readFileSync(
      path.join(ROOT, 'frontend/src/features/admin/components/AdminAppealsSection.jsx'),
      'utf8'
    );
    assert.match(adminAppealsSrc, /Account Decision Review/);
    assert.match(adminAppealsSrc, /Job Decision Review/);
    assert.match(adminAppealsSrc, /Mark Under Review/);

    void AdminVerificationsSection;
    void AdminAppealsSection;
  } finally {
    await vite.close();
  }
});
