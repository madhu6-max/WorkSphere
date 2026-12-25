import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

test('Collapsible sidebar: complete collapse, persistence, accessibility, reduced motion, 6 languages', async () => {
  const layoutSrc = fs.readFileSync('frontend/src/shared/layouts/DashboardLayout.jsx', 'utf8');
  const sidebarSrc = fs.readFileSync('frontend/src/shared/layouts/navigation/Sidebar.jsx', 'utf8');
  const cssSrc = fs.readFileSync('frontend/src/app/index.css', 'utf8');

  // Verify persistence key and layout expansion classes
  assert.ok(layoutSrc.includes("'worksphere_sidebar_collapsed_v1'"), 'Must persist sidebar state in localStorage');
  assert.ok(layoutSrc.includes("isSidebarCollapsed ? 'lg:ps-0' : 'lg:ps-64'"), 'Main wrapper must reclaim full width when collapsed');
  assert.ok(layoutSrc.includes("isSidebarCollapsed ? 'max-w-none' : 'max-w-6xl'"), 'Main inner container must expand when collapsed');
  assert.ok(layoutSrc.includes('fixed top-1/2'), 'Toggle button must stay vertically centered while scrolling');
  assert.ok(layoutSrc.includes('duration-[250ms]'), 'Transition duration must be 200-300ms');
  assert.ok(layoutSrc.includes('motion-reduce:transition-none'), 'Must respect reduced motion');
  assert.ok(layoutSrc.includes('hidden lg:inline-flex'), 'Desktop toggle must not interfere with mobile drawer');
  assert.ok(layoutSrc.includes('aria-expanded={!isSidebarCollapsed}'), 'Must expose aria-expanded');
  assert.ok(layoutSrc.includes('aria-controls="workspace-sidebar"'), 'Must link toggle to sidebar id');
  assert.ok(layoutSrc.includes('title={toggleLabel}'), 'Must expose translated tooltip via title');

  // Verify full off-screen collapse without icon-only strip or leaked focus
  assert.ok(sidebarSrc.includes('id="workspace-sidebar"'), 'Sidebar must have matching id');
  assert.ok(sidebarSrc.includes('lg:-translate-x-full'), 'Sidebar must slide fully off-screen');
  assert.ok(sidebarSrc.includes('lg:invisible'), 'Collapsed sidebar must become invisible');
  assert.ok(sidebarSrc.includes('inert={Boolean(isCollapsed)}'), 'Collapsed sidebar must be inert for keyboard focus');

  // Verify global CSS respects reduced motion preference and app toggle
  assert.ok(cssSrc.includes('prefers-reduced-motion: reduce'));
  assert.ok(cssSrc.includes('data-ws-motion="reduce"'));

  // Verify all 6 locales expose non-empty collapse/expand tooltips and Sidebar renders cleanly
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [
      { Sidebar },
      { AuthContext },
      { RoleContext },
      { LanguageContext },
      ...localeModules
    ] = await Promise.all([
      vite.ssrLoadModule('/src/shared/layouts/navigation/Sidebar.jsx'),
      vite.ssrLoadModule('/src/features/auth/context/authContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/roleContextInstance.js'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeModules[i][code] || localeModules[i].default;
      assert.ok(dict?.nav?.collapseSidebar && dict.nav.collapseSidebar.trim().length > 0, `Missing nav.collapseSidebar in ${code}`);
      assert.ok(dict?.nav?.expandSidebar && dict.nav.expandSidebar.trim().length > 0, `Missing nav.expandSidebar in ${code}`);
    }

    const renderSidebar = (isCollapsed) =>
      renderToStaticMarkup(
        React.createElement(
          AuthContext.Provider,
          {
            value: {
              user: { id: 'u-1', email: 'u@example.com' },
              hasWorkerRole: true,
              hasRecruiterRole: true,
              isAdmin: false,
            },
          },
          React.createElement(
            RoleContext.Provider,
            {
              value: {
                activeRole: 'WORKER',
                setActiveRole: () => {},
                isRecruiterMode: false,
                isAdminMode: false,
              },
            },
            React.createElement(
              LanguageContext.Provider,
              { value: { language: 'en', direction: 'ltr', t: (_k, fb) => fb || _k } },
              React.createElement(MemoryRouter, { initialEntries: ['/dashboard'] }, React.createElement(Sidebar, { isCollapsed }))
            )
          )
        )
      );

    const expandedHtml = renderSidebar(false);
    const collapsedHtml = renderSidebar(true);

    assert.ok(expandedHtml.includes('lg:translate-x-0'), 'Expanded sidebar should sit on screen');
    assert.ok(!expandedHtml.includes('aria-hidden="true" id="workspace-sidebar"'));
    assert.ok(collapsedHtml.includes('lg:-translate-x-full'), 'Collapsed sidebar should slide off screen');
    assert.ok(collapsedHtml.includes('aria-hidden="true"'), 'Collapsed sidebar should be aria-hidden');
    assert.ok(collapsedHtml.includes('inert=""') || collapsedHtml.includes('inert'), 'Collapsed sidebar should be inert');
  } finally {
    await vite.close();
  }
});
