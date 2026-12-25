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
  {
    userId = 'proto-worker-rahul',
    activeRole = 'JOB_SEEKER',
    hasWorkerRole = true,
    hasRecruiterRole = false,
    isAdmin = false,
    initialEntries = ['/analytics'],
  } = {}
) {
  const authValue = {
    user: { id: userId, email: 'test@worksphere.local', user_metadata: { full_name: 'Test User' } },
    profile: { id: userId, full_name: 'Test User', country_code: 'IN', preferred_language: 'en' },
    workerProfile: { user_id: userId, preferred_city: 'Hyderabad', preferred_country: 'IN' },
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

test('WORKSPHERE Recommendation Accuracy & Analytics Redesign Verification', async () => {
  installMemoryStorage();

  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [
      {
        MATCH_WEIGHTS,
        classifyRecommendationTier,
        computeJobMatch,
        normalizeSkillToken,
      },
      { fetchWorkerRecommendations },
      { AuthContext },
      { LanguageContext },
      { RoleContext },
      { AccessibilityContext },
      { AnalyticsPage },
      { WorkerAnalyticsPanel },
      { RecruiterAnalyticsPanel },
      { AdminAnalyticsPanel },
      {
        WORKER_ANALYTICS_SECTIONS,
        RECRUITER_ANALYTICS_SECTIONS,
        ADMIN_ANALYTICS_SECTIONS,
      },
      { StatCard },
      { TimeSeriesBarChart },
      { isPrototypeId },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/jobs/utils/jobMatching.js'),
      vite.ssrLoadModule('/src/features/jobs/services/matchingService.js'),
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
      vite.ssrLoadModule('/src/shared/utils/accessibilityPreferences.js'),
      vite.ssrLoadModule('/src/features/job-seeker/pages/AnalyticsPage.jsx'),
      vite.ssrLoadModule('/src/features/job-seeker/components/WorkerAnalyticsPanel.jsx'),
      vite.ssrLoadModule('/src/features/recruiter/components/RecruiterAnalyticsPanel.jsx'),
      vite.ssrLoadModule('/src/features/admin/components/AdminAnalyticsPanel.jsx'),
      vite.ssrLoadModule('/src/features/job-seeker/utils/analyticsUtils.js'),
      vite.ssrLoadModule('/src/shared/components/cards/StatCard.jsx'),
      vite.ssrLoadModule('/src/shared/components/analytics/AnalyticsCharts.jsx'),
      vite.ssrLoadModule('/src/features/profile-settings/services/prototypeStore.js'),
    ]);

    const contexts = { AuthContext, LanguageContext, RoleContext, AccessibilityContext };

    // 1. Verify configurable 6-factor weights sum cleanly to 1.0
    const weightSum =
      MATCH_WEIGHTS.skills +
      MATCH_WEIGHTS.interests +
      MATCH_WEIGHTS.location +
      MATCH_WEIGHTS.employmentType +
      MATCH_WEIGHTS.availability +
      MATCH_WEIGHTS.pay;
    assert.ok(Math.abs(weightSum - 1) < 1e-9);

    assert.equal(normalizeSkillToken('Cyber-Security!'), 'cyber security');

    // 2. Cybersecurity skill matching + alias normalization + unrelated suppression
    const cyberWorker = {
      profile: { country_code: 'IN', city: 'Bengaluru' },
      workerProfile: {
        preferred_country: 'IN',
        preferred_city: 'Bengaluru',
        preferred_job_types: ['FULL_TIME'],
        availability_status: 'AVAILABLE',
        expected_pay_min: 60000,
        expected_pay_currency: 'INR',
      },
      availability: { availability_status: 'AVAILABLE' },
      workerSkillIds: new Set(['s-cyber']),
      workerSkillNames: new Set(['cybersecurity', 'network security']),
      workerInterests: ['Cybersecurity', 'Information Technology'],
      workerCurrency: 'INR',
    };

    const cyberJob = {
      id: 'job-cyber-soc',
      title: 'SOC Information Security Analyst',
      description: 'Monitor network security alerts and vulnerability scanning.',
      country_code: 'IN',
      city: 'Bengaluru',
      employment_type: 'FULL_TIME',
      work_mode: 'HYBRID',
      salary_min: 65000,
      salary_max: 85000,
      currency_code: 'INR',
      job_categories: { id: 'cat-it', name: 'Information Technology & Software' },
      job_skills: [
        { is_required: true, skills: { id: 's-infosec', name: 'Information Security' } },
        { is_required: false, skills: { id: 's-soc', name: 'SOC Monitoring' } },
      ],
    };

    const unrelatedWarehouseJob = {
      id: 'job-unrelated-warehouse',
      title: 'Warehouse Loader',
      description: 'Loading and packing cartons at dispatch dock.',
      country_code: 'IN',
      city: 'Bengaluru',
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      salary_min: 18000,
      salary_max: 22000,
      currency_code: 'INR',
      job_categories: { id: 'cat-log', name: 'Logistics & Warehousing' },
      job_skills: [{ is_required: true, skills: { id: 's-pack', name: 'Pallet Packing' } }],
    };

    const unrelatedKitchenJob = {
      id: 'job-unrelated-kitchen',
      title: 'Commercial Dishwasher',
      description: 'Kitchen sanitation and dishwashing.',
      country_code: 'IN',
      city: 'Bengaluru',
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      salary_min: 14000,
      salary_max: 16000,
      currency_code: 'INR',
      job_categories: { id: 'cat-hosp', name: 'Hospitality' },
      job_skills: [{ is_required: true, skills: { id: 's-clean', name: 'Kitchen Sanitation' } }],
    };

    const cyberMatch = computeJobMatch(cyberJob, cyberWorker);
    const warehouseMatch = computeJobMatch(unrelatedWarehouseJob, cyberWorker);
    const kitchenMatch = computeJobMatch(unrelatedKitchenJob, cyberWorker);

    assert.ok(cyberMatch.totalScore >= 70, `Expected cyberMatch >= 70, got ${cyberMatch.totalScore}`);
    assert.equal(classifyRecommendationTier(cyberMatch), 'BEST');
    assert.ok(cyberMatch.reasons.some((r) => /skill|domain|location|employment/i.test(r)));

    // Both unrelated jobs share full location + full-time + availability yet must be suppressed <= 24
    assert.ok(warehouseMatch.totalScore <= 24, `Warehouse match inflated: ${warehouseMatch.totalScore}`);
    assert.ok(kitchenMatch.totalScore <= 24, `Kitchen match inflated: ${kitchenMatch.totalScore}`);
    assert.equal(warehouseMatch.isUnrelatedDamped, true);
    assert.equal(classifyRecommendationTier(warehouseMatch), 'EXPLORE');

    // 3. Farming interest / category compatibility
    const farmingWorker = {
      profile: { country_code: 'IN', city: 'Guntur' },
      workerProfile: {
        preferred_country: 'IN',
        preferred_city: 'Guntur',
        preferred_job_types: ['SEASONAL', 'FULL_TIME'],
      },
      workerSkillIds: new Set(),
      workerSkillNames: new Set(['drip irrigation']),
      workerInterests: ['Farming'],
      workerCurrency: 'INR',
    };

    const farmJob = {
      id: 'job-agri-1',
      title: 'Organic Crop Supervisor',
      description: 'Oversee greenhouse crop cultivation and irrigation.',
      country_code: 'IN',
      city: 'Guntur',
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      job_categories: { id: 'cat-agri', name: 'Agriculture & Farming' },
      job_skills: [{ is_required: true, skills: { id: 's-irrig', name: 'Drip Irrigation' } }],
    };

    const farmMatch = computeJobMatch(farmJob, farmingWorker);
    assert.ok(farmMatch.factors.I.score >= 85);
    assert.ok(farmMatch.totalScore >= 75);
    assert.equal(classifyRecommendationTier(farmMatch), 'BEST');

    // 4. Incomplete profile & missing job skills never fabricate skills
    const emptyWorker = {
      profile: null,
      workerProfile: null,
      availability: null,
      workerSkillIds: new Set(),
      workerSkillNames: new Set(),
      workerInterests: [],
    };
    const noSkillsMatch = computeJobMatch(
      { id: 'job-empty-skills', title: 'General Helper', country_code: 'IN' },
      emptyWorker
    );
    assert.equal(noSkillsMatch.factors.S.isMissingData, true);
    assert.deepEqual(noSkillsMatch.factors.S.matchedSkills, []);
    assert.equal(noSkillsMatch.factors.I.isMissingData, true);

    // 5. Prototype vs UUID isolation check & tiered recommendation grouping
    const recResult = await fetchWorkerRecommendations('proto-worker-rahul', 10);
    assert.ok(Array.isArray(recResult.recommendations));
    assert.ok(Array.isArray(recResult.bestMatches));
    assert.ok(Array.isArray(recResult.otherOpportunities));
    assert.ok(recResult.allScored.every((entry) => typeof entry.job.is_prototype === 'boolean'));
    assert.equal(isPrototypeId('proto-worker-rahul'), true);
    assert.equal(isPrototypeId('550e8400-e29b-41d4-a716-446655440000'), false);

    // 6. Analytics & Insights page copy & strict role isolation
    const workerPageHtml = renderWithProviders(
      contexts,
      React.createElement(AnalyticsPage),
      { hasWorkerRole: true, hasRecruiterRole: false, isAdmin: false }
    );
    assert.ok(workerPageHtml.includes('Analytics &amp; Insights'));
    assert.ok(workerPageHtml.includes('Track your activity, progress and opportunities in one place.'));
    assert.ok(!workerPageHtml.includes('Platform Admin Analytics'));
    assert.ok(!workerPageHtml.includes('Recruiter Analytics'));

    // 7. Single-section exclusivity in Worker, Recruiter, and Admin panels
    assert.deepEqual(
      WORKER_ANALYTICS_SECTIONS.map((s) => s.label),
      ['Overview', 'Applications', 'Interviews', 'Offers', 'Saved Jobs', 'Job Matches']
    );
    assert.deepEqual(
      RECRUITER_ANALYTICS_SECTIONS.map((s) => s.label),
      ['Overview', 'Job Performance', 'Applications', 'Interviews', 'Hiring Outcomes']
    );
    assert.deepEqual(
      ADMIN_ANALYTICS_SECTIONS.map((s) => s.label),
      ['Overview', 'Users & Jobs', 'Applications & Hiring', 'Trust & Moderation', 'Geography & Categories']
    );

    const mockWorkerData = {
      scope: 'WORKER_OWN',
      totals: {
        applicationsInRange: 2,
        applicationsAllTime: 3,
        interviewsInRange: 1,
        offersInRange: 1,
        savedJobsInRange: 2,
        savedJobsAllTime: 4,
        skillsCount: 3,
        interestsCount: 2,
      },
      applicationsByStatus: { APPLIED: 2 },
      interviewsByStatus: { SCHEDULED: 1, COMPLETED: 0 },
      interviewsByMode: { ONLINE: 1 },
      employmentsByStatus: { JOINED: 1 },
      offerSalaryByCurrency: [],
      completion: { percentage: 83, checks: [{ label: 'Full name added', done: true }] },
      matchInsights: {
        totalEvaluatedJobs: 5,
        avgMatchScore: 68,
        strongMatchesCount: 0,
        factorAverages: null,
        topMatchedSkills: [],
        topMissingSkills: [],
        topJobs: [],
      },
      activitySeries: [],
      recentApplications: [],
      recentInterviews: [],
      recentOffers: [],
      recentSavedJobs: [],
    };

    const workerOverviewHtml = renderWithProviders(
      contexts,
      React.createElement(WorkerAnalyticsPanel, {
        data: mockWorkerData,
        dateRangeLabel: 'Last 30 days',
        initialSection: 'overview',
      })
    );
    assert.ok(workerOverviewHtml.includes('Applications Submitted'));
    assert.ok(workerOverviewHtml.includes('Worker Profile Completion'));
    // Must NOT crowd Overview with Applications chart / Matches factor breakdown simultaneously
    assert.ok(!workerOverviewHtml.includes('Application Activity Over Time'));
    assert.ok(!workerOverviewHtml.includes('Compatibility Factor Breakdown'));

    const workerMatchesHtml = renderWithProviders(
      contexts,
      React.createElement(WorkerAnalyticsPanel, {
        data: mockWorkerData,
        dateRangeLabel: 'Last 30 days',
        initialSection: 'matches',
      })
    );
    assert.ok(workerMatchesHtml.includes('Compatibility Factor Breakdown'));
    assert.ok(
      workerMatchesHtml.includes('We couldn&#x27;t find strong matches right now') ||
        workerMatchesHtml.includes("We couldn't find strong matches right now")
    );
    assert.ok(!workerMatchesHtml.includes('Worker Profile Completion'));

    const mockRecruiterData = {
      scope: 'RECRUITER_OWN',
      totals: { jobsAllTime: 2, publishedJobsCount: 1, jobsInRange: 1, activeVacancies: 3, filledVacancies: 1, totalVacancies: 4, vacancyFillRatePct: 25, applicationsInRange: 5, applicationsAllTime: 5, interviewsInRange: 2, offersInRange: 1, joinedOrCompletedInRange: 1 },
      conversionRates: { screenOrInterviewPct: 40, offerFromApplicationPct: 20, hireAcceptancePct: 100, denominators: { applications: 5, offers: 1 } },
      jobsByStatus: { PUBLISHED: 1, DRAFT: 1 },
      applicationsByStatus: { APPLIED: 5 },
      interviewsByStatus: { SCHEDULED: 2, COMPLETED: 0 },
      interviewsByMode: { ONLINE: 2 },
      employmentsByStatus: { JOINED: 1 },
      offerSalaryByCurrency: [],
      jobPerformance: [{ id: 'j1', title: 'Security Analyst', status: 'PUBLISHED', vacancies: 2, filledVacancies: 1, applicationsCount: 5, interviewsCount: 2, offersCount: 1, hiresCount: 1 }],
      activitySeries: [],
      recentInterviews: [],
    };

    const recOverviewHtml = renderWithProviders(
      contexts,
      React.createElement(RecruiterAnalyticsPanel, {
        data: mockRecruiterData,
        dateRangeLabel: 'Last 30 days',
        initialSection: 'overview',
      })
    );
    assert.ok(recOverviewHtml.includes('Jobs Created'));
    assert.ok(!recOverviewHtml.includes('Job Posting Performance'));

    const recPerfHtml = renderWithProviders(
      contexts,
      React.createElement(RecruiterAnalyticsPanel, {
        data: mockRecruiterData,
        dateRangeLabel: 'Last 30 days',
        initialSection: 'performance',
      })
    );
    assert.ok(recPerfHtml.includes('Job Posting Performance'));
    assert.ok(recPerfHtml.includes('recruiter-job-status-filter'));
    assert.ok(!recPerfHtml.includes('Recruitment Activity Over Time'));

    const mockAdminData = {
      scope: 'PLATFORM_WIDE',
      users: { totalRegistered: 10, workers: 6, recruiters: 3, admins: 1 },
      jobs: { total: 8, activeVacancies: 12, byStatus: { PUBLISHED: 6, DRAFT: 2 } },
      applications: { inRange: 15, total: 20, byStatus: { APPLIED: 10 } },
      interviews: { inRange: 4 },
      employments: { inRange: 2, total: 3, byStatus: { COMPLETED: 1 }, byCurrency: [] },
      moderation: {
        reportsByStatus: { PENDING: 1 },
        verificationsByStatus: { PENDING: 2, VERIFIED: 3, REJECTED: 0 },
        disputesByStatus: { OPEN: 0 },
        appealsByStatus: { PENDING: 1 },
        riskByStatus: { PENDING: 0 },
        duplicatesByStatus: { PENDING: 0 },
      },
      countryDistribution: [],
      categoryDistribution: [],
      activitySeries: [],
    };

    const adminModHtml = renderWithProviders(
      contexts,
      React.createElement(AdminAnalyticsPanel, {
        data: mockAdminData,
        dateRangeLabel: 'Last 30 days',
        initialSection: 'moderation',
      })
    );
    assert.ok(adminModHtml.includes('Reports &amp; Moderation Queues'));
    assert.ok(!adminModHtml.includes('Job Distribution by Country'));

    // 8. Dark/Light theme CSS token usage in StatCard & TimeSeriesBarChart (no hardcoded text-slate-900 / bg-white)
    const statHtml = renderToStaticMarkup(
      React.createElement(StatCard, { label: 'Metric', value: '42', helper: 'Active' })
    );
    assert.ok(statHtml.includes('var(--ws-text)'));
    assert.ok(!statHtml.includes('text-slate-900'));

    const chartHtml = renderToStaticMarkup(
      React.createElement(TimeSeriesBarChart, {
        title: 'Activity',
        subtitle: 'Sub',
        buckets: [{ key: 'k1', label: 'Jan', apps: 3 }],
        series: [{ key: 'apps', label: 'Apps', color: '#0A66C2' }],
      })
    );
    assert.ok(chartHtml.includes('var(--ws-border-subtle)'));
    assert.ok(chartHtml.includes('var(--ws-text-muted)'));
    assert.ok(!chartHtml.includes('#e2e8f0'));

    // Confirm mobile overflow-safe classes exist on section tablists
    assert.ok(workerOverviewHtml.includes('overflow-x-auto'));
    const dashboardFile = fs.readFileSync(
      path.join(process.cwd(), 'frontend/src/features/job-seeker/pages/DashboardPage.jsx'),
      'utf8'
    );
    assert.ok(!dashboardFile.includes('job.matchScore || 70'));
    assert.ok(dashboardFile.includes('Best Matches'));
    assert.ok(dashboardFile.includes('Other Opportunities'));
  } finally {
    await vite.close();
  }
});
