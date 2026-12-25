import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

function installMemoryStorage(seedJson = null) {
  const store = new Map();
  if (seedJson !== null) {
    store.set('ws_prototype_state_v1', JSON.stringify(seedJson));
  }
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

function renderWithProviders(
  { AuthContext, LanguageContext, RoleContext, AccessibilityContext },
  element,
  {
    userId = '550e8400-e29b-41d4-a716-446655440000',
    activeRole = 'RECRUITER',
    hasWorkerRole = true,
    hasRecruiterRole = true,
    isAdmin = false,
    initialEntries = ['/recruiter/applications'],
  } = {}
) {
  const authValue = {
    user: { id: userId, email: 'recruiter@example.com', user_metadata: { full_name: 'Real Recruiter' } },
    profile: { id: userId, full_name: 'Real Recruiter', country_code: 'IN', preferred_language: 'en' },
    workerProfile: null,
    recruiterProfile: { user_id: userId, business_name: 'Real Co', verification_status: 'VERIFIED' },
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
    isAuthenticated: true,
    isLoading: false,
    isOnboardingComplete: true,
  };
  const roleValue = {
    activeRole,
    setActiveRole: () => {},
    isRecruiterMode: activeRole === 'RECRUITER',
    isAdminMode: activeRole === 'ADMIN',
  };
  const langValue = {
    language: 'en',
    direction: 'ltr',
    t: (_key, fallback) => fallback || _key,
  };
  const accValue = {
    preferences: { voiceSearch: true, textScale: 'normal', highContrast: false, reducedMotion: false },
  };

  return renderToStaticMarkup(
    React.createElement(
      AuthContext.Provider,
      { value: authValue },
      React.createElement(
        RoleContext.Provider,
        { value: roleValue },
        React.createElement(
          LanguageContext.Provider,
          { value: langValue },
          React.createElement(
            AccessibilityContext.Provider,
            { value: accValue },
            React.createElement(MemoryRouter, { initialEntries }, element)
          )
        )
      )
    )
  );
}

test('Demo applicant removal, notification cleanup, and Recruiter Applicants page getPrototypeJobs fix', async () => {
  // Seed legacy v2 cached prototype state with Rahul Kumar demo app & fake notifications
  const realUserUuid = '550e8400-e29b-41d4-a716-446655440000';
  const legacyV2State = {
    version: 1,
    demoSeedVersion: 2,
    users: {},
    jobs: [
      {
        id: `proto-rec-job-${realUserUuid.slice(0, 8)}`,
        recruiter_id: realUserUuid,
        title: 'Operations & Customer Coordinator (Demo Listing)',
        status: 'PUBLISHED',
      },
      {
        id: 'proto-rec-job-custom01',
        recruiter_id: realUserUuid,
        title: 'Genuine Local Test Job',
        status: 'PUBLISHED',
      },
    ],
    applications: [
      {
        id: 'proto-app-demo-rahul-101',
        job_id: 'proto-job-101',
        worker_id: 'proto-seeker-rahul',
        applicant_name: 'Rahul Kumar',
        status: 'APPLIED',
        applied_at: new Date().toISOString(),
      },
      {
        id: `proto-app-demo-${realUserUuid.slice(0, 8)}`,
        job_id: `proto-rec-job-${realUserUuid.slice(0, 8)}`,
        worker_id: 'proto-applicant-rahul',
        applicant_name: 'Rahul Kumar',
        status: 'APPLIED',
        applied_at: new Date().toISOString(),
      },
      {
        id: 'proto-app-real-test-99',
        job_id: 'proto-rec-job-custom01',
        worker_id: 'proto-worker-valid',
        applicant_name: 'Genuine Candidate',
        status: 'APPLIED',
        applied_at: new Date().toISOString(),
      },
    ],
    notificationsByUser: {
      [realUserUuid]: [
        {
          id: `proto-notif-welcome-${realUserUuid}`,
          notification_type: 'WELCOME',
          title: 'Welcome to WORKSPHERE',
          is_read: false,
        },
        {
          id: 'proto-notif-legacy-l1',
          notification_type: 'VERIFICATION_SUBMITTED',
          title: 'Level 1 verification submitted',
          is_read: false,
        },
        {
          id: 'proto-notif-valid-event',
          notification_type: 'INTERVIEW_SCHEDULED',
          title: 'Interview scheduled for Genuine Candidate',
          is_read: false,
        },
      ],
      'proto-recruiter-technova': [
        {
          id: 'proto-notif-arjun-1',
          notification_type: 'APPLICATION_RECEIVED',
          title: 'New applicant for Frontend Support Engineer',
          message: 'Rahul Kumar applied to your IT listing.',
          is_read: false,
        },
      ],
    },
  };

  installMemoryStorage(legacyV2State);
  // Simulated successful empty DB rows are distinct from network failure.
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async (input, init={}) => {
    const url=typeof input==='string'?input: input?.url || String(input);
    if (url.startsWith(process.env.VITE_SUPABASE_URL)) {
      return new Response(init.method==='HEAD'?null:JSON.stringify([]),{status:200,headers:{'Content-Type':'application/json','Content-Range':'*/0'}});
    }
    return new Response(JSON.stringify({available:false}),{status:503,headers:{'Content-Type':'application/json'}});
  };

  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [
      {
        DEMO_ACCOUNT_PRESETS,
        ensurePrototypeUserSeed,
        getPrototypeApplicationsForRecruiter,
        getPrototypeJobs,
        getPrototypeNotifications,
        savePrototypeOnboarding,
        setActiveDemoPersonaKey,
      },
      { fetchRecruiterApplications },
      { fetchRecruiterDashboardData },
      { fetchNotifications, fetchUnreadNotificationCount },
      { RecruiterDashboardPage },
      { RecruiterApplicationsPage },
      { AuthContext },
      { LanguageContext },
      { RoleContext },
      { AccessibilityContext },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/profile-settings/services/prototypeStore.js'),
      vite.ssrLoadModule('/src/features/applications/services/applicationService.js'),
      vite.ssrLoadModule('/src/features/job-seeker/services/dashboardService.js'),
      vite.ssrLoadModule('/src/features/notifications/services/notificationService.js'),
      vite.ssrLoadModule('/src/features/recruiter/pages/RecruiterDashboardPage.jsx'),
      vite.ssrLoadModule('/src/features/applications/pages/RecruiterApplicationsPage.jsx'),
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
      vite.ssrLoadModule('/src/shared/utils/accessibilityPreferences.js'),
    ]);

    // 1. Stale legacy v2 Rahul Kumar & auto-seeded demo notifications are stripped on read,
    //    while genuine non-demo prototype records remain intact.
    const arjunSeedApps = getPrototypeApplicationsForRecruiter(
      DEMO_ACCOUNT_PRESETS.arjunReddy.userId
    );
    assert.equal(arjunSeedApps.some((a) => a.applicant_name === 'Rahul Kumar'), false);
    assert.equal(getPrototypeNotifications(DEMO_ACCOUNT_PRESETS.arjunReddy.userId).length, 0);

    const migratedAppsForReal = getPrototypeApplicationsForRecruiter(realUserUuid);
    assert.equal(
      migratedAppsForReal.some((a) => a.applicant_name === 'Rahul Kumar'),
      false
    );
    assert.equal(
      migratedAppsForReal.some((a) => a.id === 'proto-app-real-test-99'),
      true
    );

    const migratedNotifs = getPrototypeNotifications(realUserUuid);
    assert.equal(
      migratedNotifs.some((n) => /welcome|level 1 verification/i.test(n.title)),
      false
    );
    assert.equal(
      migratedNotifs.some((n) => n.id === 'proto-notif-valid-event'),
      true
    );

    // 2. Fresh user registration + enabling Recruiter role never generates Rahul Kumar or Welcome notifications
    const brandNewUuid = '11111111-2222-4333-8444-555555555555';
    ensurePrototypeUserSeed(brandNewUuid, 'Fresh User', 'fresh@example.com');
    savePrototypeOnboarding(brandNewUuid, {
      fullName: 'Fresh User',
      countryCode: 'US',
      city: 'Austin',
      enableWorker: false,
      enableRecruiter: true,
      activeWorkspace: 'RECRUITER',
    });

    assert.equal(getPrototypeJobs({ recruiterId: brandNewUuid }).length, 0);
    assert.equal(getPrototypeApplicationsForRecruiter(brandNewUuid).length, 0);
    assert.equal(getPrototypeNotifications(brandNewUuid).length, 0);

    // 3. When prototype mode is NOT active, live UUID accounts stay completely isolated from prototype notifications
    setActiveDemoPersonaKey(null);
    const liveNotifResult = await fetchNotifications({ userId: realUserUuid });
    const liveUnreadCount = await fetchUnreadNotificationCount(realUserUuid);
    assert.equal(
      liveNotifResult.notifications.some((n) => String(n.id).startsWith('proto-')),
      false
    );
    assert.equal(liveUnreadCount, 0);

    // 4. fetchRecruiterApplications no longer throws `getPrototypeJobs is not defined`
    const protoResult = await fetchRecruiterApplications(DEMO_ACCOUNT_PRESETS.arjunReddy.userId);
    assert.ok(Array.isArray(protoResult.jobs));
    assert.equal(protoResult.jobs.length, 2);
    assert.deepEqual(protoResult.applications, []);

    // Live UUID recruiter with no DB rows / prototype mode off gets clean empty lists without ReferenceError
    let caughtError = null;
    try {
      const realResult = await fetchRecruiterApplications(brandNewUuid);
      assert.ok(Array.isArray(realResult.jobs));
      assert.ok(Array.isArray(realResult.applications));
      assert.equal(realResult.jobs.length, 0);
      assert.equal(realResult.applications.length, 0);
    } catch (err) {
      caughtError = err;
    }
    if (caughtError) {
      assert.equal(
        caughtError instanceof ReferenceError,
        false,
        `Must never throw ReferenceError: ${caughtError.message}`
      );
    }

    // Verify applicationService imports getPrototypeJobs explicitly
    const appServiceSrc = fs.readFileSync(
      path.join(process.cwd(), 'frontend/src/features/applications/services/applicationService.js'),
      'utf8'
    );
    assert.match(appServiceSrc, /import\s*\{[\s\S]*\bgetPrototypeJobs\b[\s\S]*\}\s*from\s*'[^']*prototypeStore'/);

    // 5. Recruiter dashboard for fresh user starts clean with zero fake counts or Rahul Kumar
    const dashboardStats = await fetchRecruiterDashboardData(brandNewUuid);
    assert.equal(dashboardStats.totalJobs, 0);
    assert.equal(dashboardStats.publishedCount, 0);
    assert.equal(dashboardStats.applicationCount, 0);
    assert.equal(dashboardStats.pendingApplicationCount, 0);
    assert.equal(dashboardStats.filledVacancies, 0);
    assert.deepEqual(dashboardStats.recentApplications, []);

    // Check RecruiterDashboardPage & RecruiterApplicationsPage render cleanly without errors
    const contexts = { AuthContext, LanguageContext, RoleContext, AccessibilityContext };
    const recDashSrc = fs.readFileSync(
      path.join(process.cwd(), 'frontend/src/features/recruiter/pages/RecruiterDashboardPage.jsx'),
      'utf8'
    );
    assert.ok(recDashSrc.includes('No applications received yet.'));

    const recDashHtml = renderWithProviders(
      contexts,
      React.createElement(RecruiterDashboardPage),
      { userId: brandNewUuid, initialEntries: ['/recruiter/dashboard'] }
    );
    assert.ok(recDashHtml.includes('Loading your recruiter dashboard...'));

    const recAppsHtml = renderWithProviders(
      contexts,
      React.createElement(RecruiterApplicationsPage),
      { userId: brandNewUuid, initialEntries: ['/recruiter/applications'] }
    );
    assert.ok(recAppsHtml.includes('Loading applications for your jobs...'));
  } finally {
    globalThis.fetch=originalFetch;
    await vite.close();
  }
});
