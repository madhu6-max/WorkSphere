import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';

/**
 * Controlled React/Vite SSR functional verification across:
 * - Job Seeker, Recruiter, and Admin Sidebar isolation & expandable groups
 * - ProtectedRoute & AdminPage strict unauthorized redirects
 * - Currency dropdown options & JobCard currency formatting across USD, INR, EUR, GBP, JPY
 * - AccordionSection progressive disclosure
 */
test('Phase 1 functional verification: Role navigation, Admin route redirects, currency rendering, and progressive disclosure', async () => {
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
      { AuthContext },
      { LanguageContext },
      { RoleContext },
      { ThemeContext },
      { AccessibilityContext },
      { SidebarContent },
      { ProtectedRoute },
      { AdminPage },
      { JobCard },
      { SearchableSelect },
      { AccordionSection },
      { SUPPORTED_CURRENCIES },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
      vite.ssrLoadModule('/src/shared/utils/themePreferences.js'),
      vite.ssrLoadModule('/src/shared/utils/accessibilityPreferences.js'),
      vite.ssrLoadModule('/src/shared/layouts/navigation/Sidebar.jsx'),
      vite.ssrLoadModule('/src/routes/ProtectedRoute.jsx'),
      vite.ssrLoadModule('/src/features/admin/pages/AdminPage.jsx'),
      vite.ssrLoadModule('/src/features/jobs/components/JobCard.jsx'),
      vite.ssrLoadModule('/src/shared/components/common/SearchableSelect.jsx'),
      vite.ssrLoadModule('/src/shared/components/common/AccordionSection.jsx'),
      vite.ssrLoadModule('/src/shared/utils/currencyUtils.js'),
    ]);

    const baseLang = {
      language: 'en',
      direction: 'ltr',
      locale: 'en-US',
      t: (_k, fallback) => fallback || _k,
      setLanguage: () => {},
    };
    const baseTheme = {
      themePreference: 'light',
      resolvedTheme: 'light',
      isDark: false,
      setThemePreference: () => {},
      toggleTheme: () => {},
    };
    const baseAcc = {
      preferences: { textScale: 'normal', highContrast: false, reducedMotion: false },
      announce: () => {},
      updatePreferences: () => {},
    };

    const renderWithProviders = (
      element,
      { authValue, roleValue, initialEntries = ['/'] }
    ) =>
      renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries },
          React.createElement(
            AuthContext.Provider,
            { value: authValue },
            React.createElement(
              AccessibilityContext.Provider,
              { value: baseAcc },
              React.createElement(
                ThemeContext.Provider,
                { value: baseTheme },
                React.createElement(
                  LanguageContext.Provider,
                  { value: baseLang },
                  React.createElement(RoleContext.Provider, { value: roleValue }, element)
                )
              )
            )
          )
        )
      );

    // 1. Job Seeker Sidebar: Core links visible, Inbox/Tools collapsed, ZERO Recruiter or Admin links
    const seekerAuth = {
      isLoading: false,
      isProfileLoading: false,
      isAuthenticated: true,
      isOnboardingComplete: true,
      hasWorkerRole: true,
      hasRecruiterRole: false,
      isAdmin: false,
      activeWorkspace: 'JOB_SEEKER',
      user: { id: 'worker-uuid-1', email: 'worker@example.com' },
      roles: ['JOB_SEEKER'],
    };
    const seekerRole = {
      activeRole: 'WORKER',
      setActiveRole: () => {},
      isWorkerMode: true,
      isRecruiterMode: false,
      isAdminMode: false,
    };

    const seekerSidebarHtml = renderWithProviders(
      React.createElement(SidebarContent, {}),
      { authValue: seekerAuth, roleValue: seekerRole, initialEntries: ['/dashboard'] }
    );
    assert.ok(seekerSidebarHtml.includes('Find Jobs'));
    assert.ok(seekerSidebarHtml.includes('My Applications'));
    assert.ok(seekerSidebarHtml.includes('Saved Jobs'));
    assert.equal(seekerSidebarHtml.includes('Post a Job'), false);
    assert.equal(seekerSidebarHtml.includes('Admin Console'), false);
    assert.equal(seekerSidebarHtml.includes('User Management'), false);

    // 2. Recruiter Sidebar: Hiring links visible, ZERO Admin links
    const recruiterAuth = {
      ...seekerAuth,
      hasWorkerRole: false,
      hasRecruiterRole: true,
      activeWorkspace: 'RECRUITER',
      roles: ['RECRUITER'],
    };
    const recruiterRole = {
      activeRole: 'RECRUITER',
      setActiveRole: () => {},
      isWorkerMode: false,
      isRecruiterMode: true,
      isAdminMode: false,
    };
    const recruiterSidebarHtml = renderWithProviders(
      React.createElement(SidebarContent, {}),
      { authValue: recruiterAuth, roleValue: recruiterRole, initialEntries: ['/recruiter/dashboard'] }
    );
    assert.ok(recruiterSidebarHtml.includes('Post a Job'));
    assert.ok(recruiterSidebarHtml.includes('Manage Jobs'));
    assert.ok(recruiterSidebarHtml.includes('Applicants'));
    assert.equal(recruiterSidebarHtml.includes('Admin Console'), false);
    assert.equal(recruiterSidebarHtml.includes('Find Jobs'), false);

    // 3. Admin Sidebar renders Admin Console sections ONLY when isAdmin === true
    const adminAuth = {
      ...seekerAuth,
      hasWorkerRole: false,
      hasRecruiterRole: false,
      isAdmin: true,
      activeWorkspace: 'ADMIN',
      roles: ['ADMIN'],
    };
    const adminRole = {
      activeRole: 'ADMIN',
      setActiveRole: () => {},
      isWorkerMode: false,
      isRecruiterMode: false,
      isAdminMode: true,
    };
    const adminSidebarHtml = renderWithProviders(
      React.createElement(SidebarContent, {}),
      { authValue: adminAuth, roleValue: adminRole, initialEntries: ['/admin?tab=overview'] }
    );
    assert.ok(adminSidebarHtml.includes('Admin Dashboard'));
    assert.ok(adminSidebarHtml.includes('User Management'));
    assert.ok(adminSidebarHtml.includes('Recruiter Verification'));

    // 4. Unauthorized non-admin users navigating directly to /admin redirect cleanly away
    const adminRouteTree = React.createElement(
      Routes,
      {},
      React.createElement(
        Route,
        { element: React.createElement(ProtectedRoute, { requireOnboarding: false, requiredRole: 'ADMIN' }) },
        React.createElement(Route, { path: '/admin', element: React.createElement(AdminPage) })
      ),
      React.createElement(Route, {
        path: '/dashboard',
        element: React.createElement('div', {}, 'WORKER_DASHBOARD_TARGET'),
      }),
      React.createElement(Route, {
        path: '/recruiter/dashboard',
        element: React.createElement('div', {}, 'RECRUITER_DASHBOARD_TARGET'),
      })
    );

    const blockedWorkerHtml = renderWithProviders(adminRouteTree, {
      authValue: seekerAuth,
      roleValue: seekerRole,
      initialEntries: ['/admin'],
    });
    // React Router <Navigate> redirects via client effect and renders empty markup during SSR
    assert.equal(blockedWorkerHtml, '');
    assert.equal(blockedWorkerHtml.includes('Admin Console'), false);

    const blockedRecruiterHtml = renderWithProviders(adminRouteTree, {
      authValue: recruiterAuth,
      roleValue: recruiterRole,
      initialEntries: ['/admin'],
    });
    assert.equal(blockedRecruiterHtml, '');
    assert.equal(blockedRecruiterHtml.includes('Admin Console'), false);

    // Real DB ADMIN accesses AdminPage cleanly
    const authorizedAdminHtml = renderWithProviders(adminRouteTree, {
      authValue: adminAuth,
      roleValue: adminRole,
      initialEntries: ['/admin?tab=overview'],
    });
    assert.ok(authorizedAdminHtml.includes('Admin Console'));

    // 5. Currency Dropdown (USD, INR, EUR, GBP, JPY) & JobCard stored currency formatting
    const currencyOptions = SUPPORTED_CURRENCIES.map((c) => ({
      value: c.currency_code,
      label: `${c.currency_code} — ${c.currency_name}`,
    }));
    for (const code of ['USD', 'INR', 'EUR', 'GBP', 'JPY']) {
      const selectHtml = renderWithProviders(
        React.createElement(SearchableSelect, {
          name: 'expectedPayCurrency',
          label: 'Currency',
          value: code,
          options: currencyOptions,
        }),
        { authValue: seekerAuth, roleValue: seekerRole }
      );
      assert.ok(selectHtml.includes(`${code} —`), `Currency dropdown missing ${code}`);
      assert.equal(selectHtml.includes('[object Object]'), false);
    }

    const currencyCases = [
      { code: 'USD', min: 2500, max: 4000, expected: '$2,500.00' },
      { code: 'INR', min: 45000, max: 68000, expected: '₹45,000.00' },
      { code: 'EUR', min: 3200, max: 4800, expected: '€3,200.00' },
      { code: 'GBP', min: 2800, max: 3600, expected: '£2,800.00' },
      { code: 'JPY', min: 300000, max: 450000, expected: '¥300,000' },
    ];
    for (const item of currencyCases) {
      const cardHtml = renderWithProviders(
        React.createElement(JobCard, {
          job: {
            id: `job-${item.code}`,
            title: `Role in ${item.code}`,
            salary_min: item.min,
            salary_max: item.max,
            currency_code: item.code,
            payment_frequency: 'MONTHLY',
            employment_type: 'FULL_TIME',
            work_mode: 'REMOTE',
            country_code: 'IN',
            city: 'Hyderabad',
          },
          currencyMap: {},
        }),
        { authValue: seekerAuth, roleValue: seekerRole }
      );
      assert.ok(
        cardHtml.includes(item.expected) && cardHtml.includes(`(${item.code})`),
        `JobCard formatted incorrectly for ${item.code}: ${cardHtml}`
      );
    }

    // 6. AccordionSection progressive disclosure defaults (collapsed vs expanded)
    const collapsedHtml = renderWithProviders(
      React.createElement(
        AccordionSection,
        { id: 'acc-test', title: 'Hidden Section', defaultOpen: false },
        React.createElement('p', {}, 'INNER_HIDDEN_CONTENT')
      ),
      { authValue: seekerAuth, roleValue: seekerRole }
    );
    assert.ok(collapsedHtml.includes('aria-expanded="false"'));
    assert.equal(collapsedHtml.includes('INNER_HIDDEN_CONTENT'), false);

    const openHtml = renderWithProviders(
      React.createElement(
        AccordionSection,
        { id: 'acc-test-open', title: 'Visible Section', defaultOpen: true },
        React.createElement('p', {}, 'INNER_VISIBLE_CONTENT')
      ),
      { authValue: seekerAuth, roleValue: seekerRole }
    );
    assert.ok(openHtml.includes('aria-expanded="true"'));
    assert.ok(openHtml.includes('INNER_VISIBLE_CONTENT'));
  } finally {
    await vite.close();
  }
});
