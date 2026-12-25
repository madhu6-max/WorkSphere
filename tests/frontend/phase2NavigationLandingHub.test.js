import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { en } from '../../frontend/src/i18n/locales/en.js';
import { te } from '../../frontend/src/i18n/locales/te.js';
import { hi } from '../../frontend/src/i18n/locales/hi.js';
import { ta } from '../../frontend/src/i18n/locales/ta.js';
import { kn } from '../../frontend/src/i18n/locales/kn.js';
import { ml } from '../../frontend/src/i18n/locales/ml.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('PublicNavbar moves Accessibility and Language controls into top navigation without removed safety links', () => {
  const source = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/PublicNavbar.jsx'), 'utf8');
  const footerSource = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/PublicFooter.jsx'), 'utf8');

  assert.match(source, /BrandLogo/);
  assert.match(source, /ThemeToggle/);
  assert.match(source, /AccessibilityQuickMenu/);
  assert.match(source, /LanguageSelector/);
  assert.match(source, /to="\/login"/);
  assert.match(source, /to="\/register"/);

  // Unnecessary safety/verification links and footer control duplicates are removed
  assert.doesNotMatch(source, /how-verification-works/i);
  assert.doesNotMatch(source, /How Verification Works/);
  assert.doesNotMatch(source, /trust-and-safety/i);
  assert.doesNotMatch(source, /Trust & Safety/);
  assert.doesNotMatch(footerSource, /AccessibilityQuickMenu/);
  assert.doesNotMatch(footerSource, /LanguageSelector/);
});

test('LandingPage keeps minimal direct entry pathways without removed promotional/safety sections', () => {
  const source = fs.readFileSync(path.join(ROOT, 'frontend/src/app/LandingPage.jsx'), 'utf8');

  assert.doesNotMatch(source, /id="how-verification-works"/);
  assert.doesNotMatch(source, /id="trust-and-safety"/);
  assert.doesNotMatch(source, /How suspicious jobs are detected/);
  assert.doesNotMatch(source, /How job seekers can report fraud/);
  assert.doesNotMatch(source, /Why candidates should never pay recruitment fees/);
  assert.doesNotMatch(source, /Credibility checks you can verify/);
  assert.doesNotMatch(source, /How recruiter & company verification improves safety/);
  assert.doesNotMatch(source, /Fraud reporting & zero-fee protection/);

  assert.match(source, /Find Work/);
  assert.match(source, /Hire Talent \/ Post a Job/);
  assert.match(source, /to="\/register"/);
  assert.match(source, /to="\/login"/);
  assert.match(source, /bg-\[var\(--ws-canvas\)\]/);
  assert.match(source, /bg-\[var\(--ws-surface\)\]/);
});

test('Workspace Selection (RoleHubPage replacement), HubLayout, PublicOnlyRoute, and AppRoutes connect onboarding to workspaces', () => {
  const workspaceSource = fs.readFileSync(path.join(ROOT, 'frontend/src/features/profile-settings/pages/RoleHubPage.jsx'), 'utf8');
  const onboardingSource = fs.readFileSync(path.join(ROOT, 'frontend/src/features/onboarding/pages/OnboardingPage.jsx'), 'utf8');
  const hubLayoutSource = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/HubLayout.jsx'), 'utf8');
  const publicOnlySource = fs.readFileSync(path.join(ROOT, 'frontend/src/routes/PublicOnlyRoute.jsx'), 'utf8');
  const appRoutesSource = fs.readFileSync(path.join(ROOT, 'frontend/src/routes/AppRoutes.jsx'), 'utf8');

  // Admin, onboarding, workspace, and returning-user routing
  assert.match(publicOnlySource, /Navigate to="\/admin" replace/);
  assert.match(publicOnlySource, /Navigate to="\/onboarding" replace/);
  assert.match(publicOnlySource, /Navigate to="\/workspace" replace/);

  // /workspace route uses HubLayout + RoleHubPage behind ProtectedRoute
  assert.match(appRoutesSource, /<Route element=\{<HubLayout \/>\}>/);
  assert.match(appRoutesSource, /path="\/workspace" element=\{<RoleHubPage \/>\}/);
  assert.match(hubLayoutSource, /ThemeToggle/);
  assert.match(hubLayoutSource, /BrandLogo/);

  // Choose Your Workspace copy & direct dashboard actions
  assert.match(workspaceSource, /Choose Your Workspace/);
  assert.match(workspaceSource, /Job Seeker/);
  assert.match(workspaceSource, /Discover opportunities, find work that matches your skills and apply\./);
  assert.match(workspaceSource, /Recruiter/);
  assert.match(workspaceSource, /Publish opportunities, discover candidates and manage hiring\./);
  assert.match(workspaceSource, /\/dashboard/);
  assert.match(workspaceSource, /\/recruiter\/dashboard/);

  // Onboarding title and 5-step progress indicator
  assert.match(onboardingSource, /Let(?:&apos;|')s Build Your Profile/);
  assert.match(onboardingSource, /5\. Work Preferences/);
  assert.match(onboardingSource, /Review Your Profile/);
});

test('LoginPage.jsx remains preserved cleanly without RoleHub/ThemeToggle modifications', () => {
  const loginSource = fs.readFileSync(path.join(ROOT, 'frontend/src/features/auth/pages/LoginPage.jsx'), 'utf8');
  assert.doesNotMatch(loginSource, /ThemeToggle/);
  assert.doesNotMatch(loginSource, /RoleHub/);
  assert.match(loginSource, /signIn\(\{ email: email\.trim\(\), password \}\)/);
});

test('All 6 locales provide non-empty Phase 2 nav, landing, and hub translation keys', () => {
  const locales = { en, te, hi, ta, kn, ml };
  const requiredNav = ['howVerificationWorks', 'trustAndSafety', 'roleHub'];
  const requiredHub = [
    'eyebrow',
    'welcomeNamed',
    'welcomeGeneric',
    'subtitle',
    'recruiterTitle',
    'recruiterDesc',
    'seekerTitle',
    'seekerDesc',
    'statusVerified',
    'statusPending',
    'statusRejected',
    'statusUnverified',
    'enableInOnboarding',
    'newRecruitment',
    'manageJobs',
    'applications',
    'verificationStatus',
    'findJobs',
    'savedJobs',
    'myApplications',
    'securityReports',
  ];
  const requiredLanding = [
    'introHeroTitle',
    'whyExistsBody',
    'ctaFindWorkTitle',
    'ctaFindWorkSubtext',
    'ctaHireTalentTitle',
    'ctaHireTalentSubtext',
    'neverPayTitle',
  ];

  for (const [code, locale] of Object.entries(locales)) {
    for (const key of requiredNav) {
      assert.ok(locale.nav?.[key]?.trim(), `Missing ${code}.nav.${key}`);
    }
    for (const key of requiredHub) {
      assert.ok(locale.hub?.[key]?.trim(), `Missing ${code}.hub.${key}`);
    }
    for (const key of requiredLanding) {
      assert.ok(locale.landing?.[key]?.trim(), `Missing ${code}.landing.${key}`);
    }
  }
});
