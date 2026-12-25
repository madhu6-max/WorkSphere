import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

function installMemoryStorage() {
  const store = new Map();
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
  { userId = 'proto-worker-rahul', activeRole = 'JOB_SEEKER', initialEntries = ['/'] } = {}
) {
  const authValue = {
    user: userId ? { id: userId, email: 'test@worksphere.local', user_metadata: { full_name: 'Test User' } } : null,
    profile: { id: userId, full_name: 'Test User', country_code: 'IN', preferred_language: 'en' },
    workerProfile: { user_id: userId, preferred_city: 'Hyderabad', preferred_country: 'IN' },
    hasWorkerRole: true,
    hasRecruiterRole: true,
    isAdmin: false,
    isAuthenticated: Boolean(userId),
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

test('Task 1–5 verification: Job comparison & UUID isolation, matching factor consistency, and Floating AI Agent', async () => {
  installMemoryStorage();

  // Spy/stub network calls to Supabase in offline test environment AND assert zero proto-* IDs ever leak to Supabase
  const originalFetch = globalThis.fetch;
  const supabaseRequests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    if (url.startsWith(process.env.VITE_SUPABASE_URL)) {
      assert.equal(
        /proto-/i.test(url) || /proto-/i.test(bodyText),
        false,
        `Prototype ID leaked into Supabase request: ${url} ${bodyText}`
      );
      supabaseRequests.push({ url, method: init?.method || 'GET', bodyText });
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ available: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
    ssr: {
      external: ['react', 'react-dom', 'react-router-dom', 'lucide-react', '@supabase/supabase-js'],
    },
  });

  try {
    const [
      {
        addJobToComparison,
        clearJobComparisons,
        fetchComparisonJobIds,
        fetchJobComparisons,
        MAX_COMPARISON_JOBS,
        removeJobFromComparison,
      },
      { getPrototypeJobs },
      { savePrototypeRecruiterJob },
      { fetchJobTranslations },
      { analyzeJobSafetyBackend, submitModerationAppeal },
      { buildWorkerMatchInsights, fetchWorkerAnalytics },
      { computeJobMatch },
      { buildSearchUrlFromFilters, runFloatingAssistantTurn },
      { WorkerAnalyticsPanel },
      { ComparePage },
      { FloatingAiAgent },
      { AuthContext },
      { LanguageContext },
      { RoleContext },
      { AccessibilityContext },
      {
        JOB_SEEKER_NAV_GROUPS,
        RECRUITER_NAV_GROUPS,
        ADMIN_NAV_GROUPS,
      },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/jobs/services/comparisonService.js'),
      vite.ssrLoadModule('/src/features/profile-settings/services/prototypeStore.js'),
      vite.ssrLoadModule('/src/features/jobs/services/jobService.js'),
      vite.ssrLoadModule('/src/features/jobs/services/jobTranslationService.js'),
      vite.ssrLoadModule('/src/features/verification/services/trustSafetyService.js'),
      vite.ssrLoadModule('/src/features/job-seeker/services/analyticsService.js'),
      vite.ssrLoadModule('/src/features/jobs/utils/jobMatching.js'),
      vite.ssrLoadModule('/src/features/ai-agent/services/aiService.js'),
      vite.ssrLoadModule('/src/features/job-seeker/components/WorkerAnalyticsPanel.jsx'),
      vite.ssrLoadModule('/src/features/jobs/pages/ComparePage.jsx'),
      vite.ssrLoadModule('/src/features/ai-agent/components/FloatingAiAgent.jsx'),
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
      vite.ssrLoadModule('/src/shared/utils/accessibilityPreferences.js'),
      vite.ssrLoadModule('/src/shared/layouts/navigation/navigationItems.js'),
    ]);

    const contexts = { AuthContext, LanguageContext, RoleContext, AccessibilityContext };

    // --- Task 1 & 2: Prototype ID isolation & Full Job Comparison Workflow ---
    const realUuidUser = '11111111-1111-4111-8111-111111111111';
    const customProto = await savePrototypeRecruiterJob({
      recruiterId: 'proto-recruiter-custom',
      recruiterName: 'Local Test Org',
      formValues: {
        id: 'proto-rec-job-61ccfed8',
        title: 'Solar Panel Technician',
        description: 'Install residential rooftop panels.',
        employment_type: 'FULL_TIME',
        work_mode: 'ONSITE',
        country_code: 'IN',
        city: 'Pune',
        salary_min: 22000,
        salary_max: 28000,
        currency_code: 'INR',
        payment_frequency: 'MONTHLY',
        vacancies: 3,
        resume_requirement: 'OPTIONAL',
      },
      skillNames: ['Electrical Wiring & Repair'],
      categoryName: 'Skilled Trades',
      status: 'PUBLISHED',
    });
    assert.equal(customProto.id, 'proto-rec-job-61ccfed8');

    const seedJobs = getPrototypeJobs({ status: 'PUBLISHED' }).filter((j) => j.id !== customProto.id);
    assert.ok(seedJobs.length >= 3);

    await assert.rejects(() => addJobToComparison(customProto.id,realUuidUser),/cannot be mixed/);
    assert.deepEqual(await fetchComparisonJobIds(realUuidUser),[]);
    const add1 = await addJobToComparison(customProto.id, 'proto-worker-test-compare');
    assert.equal(add1.alreadyAdded, false);

    const dup = await addJobToComparison(customProto.id, 'proto-worker-test-compare');
    assert.equal(dup.alreadyAdded, true);

    await addJobToComparison(seedJobs[0].id, 'proto-worker-test-compare');
    await addJobToComparison(seedJobs[1].id, 'proto-worker-test-compare');
    await addJobToComparison(seedJobs[2].id, 'proto-worker-test-compare');

    const ids = await fetchComparisonJobIds('proto-worker-test-compare');
    assert.equal(ids.length, MAX_COMPARISON_JOBS);
    assert.equal(ids[0], 'proto-rec-job-61ccfed8');

    await assert.rejects(
      () => addJobToComparison('proto-rec-job-extra99', 'proto-worker-test-compare'),
      /compare up to 4 jobs/i
    );

    await addJobToComparison('proto-rec-job-61ccfed8', 'proto-worker-rahul');
    const protoRows = await fetchJobComparisons('proto-worker-rahul');
    assert.equal(protoRows.length, 1);
    assert.equal(protoRows[0].jobs.title, 'Solar Panel Technician');

    await removeJobFromComparison('proto-rec-job-61ccfed8', 'proto-worker-test-compare');
    assert.equal((await fetchComparisonJobIds('proto-worker-test-compare')).length, 3);

    await clearJobComparisons('proto-worker-test-compare');
    assert.deepEqual(await fetchComparisonJobIds('proto-worker-test-compare'), []);

    assert.deepEqual(await fetchJobTranslations('proto-rec-job-61ccfed8'), []);
    assert.equal(await analyzeJobSafetyBackend('proto-rec-job-61ccfed8'), null);
    await assert.rejects(
      () => submitModerationAppeal({ jobId: 'proto-rec-job-61ccfed8', reason: 'Test reason', details: 'Testing prototype block.' }),
      /prototype/i
    );

    const compareHtml = renderWithProviders(contexts, React.createElement(ComparePage), {
      userId: 'proto-worker-rahul',
      activeRole: 'JOB_SEEKER',
      initialEntries: ['/compare'],
    });
    assert.ok(compareHtml.includes('Compare Jobs') || compareHtml.includes('Loading job comparisons'));

    // --- Task 3: Matching Insights Factor Keys & Honest Missing Data ---
    const jobA = {
      id: 'proto-job-match-a',
      title: 'React Support Engineer',
      country_code: 'IN',
      city: 'Hyderabad',
      salary_min: 30000,
      salary_max: 45000,
      currency_code: 'INR',
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      job_skills: [
        { is_required: true, skills: { id: 'proto-skill-react', name: 'React' } },
        { is_required: false, skills: { id: 'proto-skill-git', name: 'Git' } },
      ],
    };

    const contextWithData = {
      profile: { country_code: 'IN' },
      workerProfile: {
        preferred_country: 'IN',
        preferred_city: 'Hyderabad',
        preferred_job_types: ['FULL_TIME'],
        availability_status: 'AVAILABLE',
      },
      availability: { availability_status: 'AVAILABLE' },
      workerSkillIds: new Set(['db-uuid-react']),
      workerSkillNames: new Set(['react']),
      workerCurrency: 'INR',
    };

    const m = computeJobMatch(jobA, contextWithData);
    assert.ok(m.factors.S.score > 50);
    assert.equal(m.factors.L.score, 100);
    assert.equal(m.factors.T.score, 100);
    assert.equal(m.factors.A.score, 100);

    const insights = buildWorkerMatchInsights([{ job: jobA, match: m }], 1, [{ name: 'React' }]);
    assert.equal(insights.avgMatchScore, m.totalScore);
    assert.ok(insights.factorAverages.skills.hasData);
    assert.equal(insights.factorAverages.skills.score, m.factors.S.score);
    assert.equal(insights.factorAverages.location.score, 100);
    assert.equal(insights.factorAverages.pay.score, 50);
    assert.equal(insights.factorAverages.employmentType.score, 100);
    assert.equal(insights.factorAverages.availability.score, 100);
    assert.equal(insights.topMatchedSkills[0]?.name, 'React');
    assert.equal(insights.topMissingSkills[0]?.name, 'Git');

    const weightedSum = Math.round(
      0.35 * insights.factorAverages.skills.rawAverage +
        0.25 * insights.factorAverages.interests.rawAverage +
        0.15 * insights.factorAverages.location.rawAverage +
        0.1 * insights.factorAverages.employmentType.rawAverage +
        0.1 * insights.factorAverages.availability.rawAverage +
        0.05 * insights.factorAverages.pay.rawAverage
    );
    assert.equal(insights.avgMatchScore, weightedSum);

    const missingContext = { profile: null, workerProfile: null, availability: null, workerSkillIds: new Set() };
    const missingMatch = computeJobMatch(jobA, missingContext);
    const missingInsights = buildWorkerMatchInsights([{ job: jobA, match: missingMatch }], 1, []);
    assert.equal(missingInsights.factorAverages.skills.hasData, false);
    assert.equal(missingInsights.factorAverages.skills.score, null);
    assert.equal(missingInsights.factorAverages.pay.hasData, false);
    assert.equal(missingInsights.factorAverages.pay.score, null);
    assert.equal(missingInsights.factorAverages.availability.isNeutralOnly, true);

    const analyticsData = await fetchWorkerAnalytics('proto-worker-rahul', { fromDate: null, toDate: null });
    assert.ok(analyticsData.matchInsights.factorAverages.skills);
    const panelHtml = renderWithProviders(
      contexts,
      React.createElement(WorkerAnalyticsPanel, {
        data: { ...analyticsData, matchInsights: missingInsights },
        dateRangeLabel: 'Last 30 days',
        initialSection: 'matches',
      })
    );
    assert.ok(panelHtml.includes('No data yet'));
    assert.ok(panelHtml.includes('Neutral (50%)'));

    // --- Task 4 & 5: Heavy page removed & Floating AI Agent working across roles ---
    const projectRoot = process.cwd();
    assert.equal(
      fs.existsSync(path.join(projectRoot, 'src/pages/assistant/AiAssistantPage.jsx')),
      false
    );

    const appRoutesSrc = fs.readFileSync(path.join(projectRoot, 'frontend/src/routes/AppRoutes.jsx'), 'utf8');
    assert.equal(appRoutesSrc.includes('/ai-assistant'), false);
    assert.equal(appRoutesSrc.includes('AiAssistantPage'), false);

    const allNavItems = [
      ...JOB_SEEKER_NAV_GROUPS.flatMap((g) => g.items),
      ...RECRUITER_NAV_GROUPS.flatMap((g) => g.items),
      ...ADMIN_NAV_GROUPS.flatMap((g) => g.items),
    ];
    assert.equal(allNavItems.some((item) => item.to === '/ai-assistant'), false);

    const appSrc = fs.readFileSync(path.join(projectRoot, 'frontend/src/app/App.jsx'), 'utf8');
    const dashboardLayoutSrc = fs.readFileSync(path.join(projectRoot, 'frontend/src/shared/layouts/DashboardLayout.jsx'), 'utf8');
    const hubLayoutSrc = fs.readFileSync(path.join(projectRoot, 'frontend/src/shared/layouts/HubLayout.jsx'), 'utf8');
    assert.ok(appSrc.includes('<AiAgentProvider>'));
    assert.ok(appSrc.includes('<FloatingAiAgent'));
    assert.equal(dashboardLayoutSrc.includes('<FloatingAiAgent'), false);
    assert.equal(hubLayoutSrc.includes('<FloatingAiAgent'), false);

    const launcherHtml = renderWithProviders(contexts, React.createElement(FloatingAiAgent), {
      userId: 'proto-worker-rahul',
      initialEntries: ['/dashboard'],
    });
    assert.ok(launcherHtml.includes('Open WORKSPHERE AI Agent'));
    assert.ok(launcherHtml.includes('aria-expanded="false"'));

    const onboardingLauncherHtml = renderWithProviders(contexts, React.createElement(FloatingAiAgent), {
      userId: 'proto-worker-rahul',
      initialEntries: ['/onboarding'],
    });
    assert.ok(onboardingLauncherHtml.includes('Open WORKSPHERE AI Agent'));

    const workspaceLauncherHtml = renderWithProviders(contexts, React.createElement(FloatingAiAgent), {
      userId: 'proto-worker-rahul',
      initialEntries: ['/workspace'],
    });
    assert.ok(workspaceLauncherHtml.includes('Open WORKSPHERE AI Agent'));

    const anonHtml = renderWithProviders(contexts, React.createElement(FloatingAiAgent), {
      userId: null,
      initialEntries: ['/dashboard'],
    });
    assert.equal(anonHtml, '');

    const seekerReply = await runFloatingAssistantTurn({
      prompt: 'Find part-time urgent jobs near my city',
      activeRole: 'JOB_SEEKER',
      userId: 'proto-worker-rahul',
      aiAvailable: false,
      workerContext: {
        workerProfile: { preferred_city: 'Hyderabad' },
        workerSkillIds: new Set(['s1']),
      },
    });
    assert.equal(seekerReply.source, 'LOCAL_ASSISTANT');
    assert.equal(seekerReply.providerUnavailableNote, true);
    assert.ok(seekerReply.action?.to?.startsWith('/jobs?'));
    assert.ok(seekerReply.action.to.includes('urgent=true'));

    const recruiterReply = await runFloatingAssistantTurn({
      prompt: 'Draft a full-time warehouse helper job in Hyderabad paying 18000 monthly',
      activeRole: 'RECRUITER',
      userId: 'proto-recruiter-technova',
      aiAvailable: false,
    });
    assert.equal(recruiterReply.source, 'LOCAL_ASSISTANT');
    assert.ok(recruiterReply.text.length > 20);
    assert.equal(recruiterReply.action?.to, '/recruiter/jobs/create');

    assert.equal(
      buildSearchUrlFromFilters({ workMode: 'REMOTE', urgentOnly: true }),
      '/jobs?workMode=REMOTE&urgent=true'
    );
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
  }
});
