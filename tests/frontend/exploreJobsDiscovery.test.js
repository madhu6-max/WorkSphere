import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const EXPECTED_CARDS = [
  ['freshers', '/jobs?exp=fresher'],
  ['wfh', '/jobs?workMode=REMOTE'],
  ['part_time', '/jobs?employmentType=PART_TIME'],
  ['women_flexible', '/jobs?discovery=flexible_inclusive'],
  ['full_time', '/jobs?employmentType=FULL_TIME'],
  ['internships', '/jobs?employmentType=INTERNSHIP'],
  ['nearby', '/jobs?nearby=1'],
  ['urgent', '/jobs?urgent=true'],
  ['daily_wage', '/jobs?employmentType=DAILY_WAGE'],
  ['freelance', '/jobs?employmentType=FREELANCE'],
  ['contract', '/jobs?employmentType=CONTRACT'],
];

const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

function getByDotPath(obj, keyPath) {
  return keyPath.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);
}

test('Explore Jobs discovery section: 11 cards, optimized images, 6 languages, honest routes', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [
      { EXPLORE_JOB_CARDS, ExploreJobsSection },
      { LanguageContext },
      ...localeModules
    ] = await Promise.all([
      vite.ssrLoadModule('/src/features/job-seeker/components/ExploreJobsSection.jsx'),
      vite.ssrLoadModule('/src/shared/context/languageContextInstance.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    assert.equal(EXPLORE_JOB_CARDS.length, 11, 'Expected exactly 11 photographic discovery cards');

    const cardMap = new Map(EXPLORE_JOB_CARDS.map((card) => [card.id, card.to]));
    for (const [id, expectedHref] of EXPECTED_CARDS) {
      assert.equal(cardMap.get(id), expectedHref, `Card "${id}" must navigate directly to ${expectedHref}`);
    }

    // Verify all referenced images exist and are optimized (<150 KB each)
    for (const card of EXPLORE_JOB_CARDS) {
      const diskPath = path.resolve('frontend/public', card.image.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Missing discovery image asset: ${diskPath}`);
      const sizeBytes = fs.statSync(diskPath).size;
      assert.ok(sizeBytes > 5_000, `Image unexpectedly tiny: ${card.image}`);
      assert.ok(sizeBytes < 150_000, `Image should be optimized (<150KB): ${card.image} is ${sizeBytes} bytes`);
    }

    // Verify SSR rendering in all 6 languages with native scripts and exact hrefs
    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeModules[i][code] || localeModules[i].default;
      const t = (key, fallback) => getByDotPath(dict, key) || fallback || key;

      const html = renderToStaticMarkup(
        React.createElement(
          LanguageContext.Provider,
          { value: { language: code, direction: 'ltr', t } },
          React.createElement(MemoryRouter, null, React.createElement(ExploreJobsSection))
        )
      );

      const escHtml = (s) => String(s).replace(/&/g, '&amp;');
      assert.ok(html.includes(escHtml(getByDotPath(dict, 'exploreJobs.heading'))), `Missing heading in ${code}`);
      assert.ok(html.includes(escHtml(getByDotPath(dict, 'exploreJobs.cards.freshers'))), `Missing freshers label in ${code}`);
      assert.ok(html.includes(escHtml(getByDotPath(dict, 'exploreJobs.cards.women'))), `Missing women label in ${code}`);
      assert.ok(html.includes(escHtml(getByDotPath(dict, 'exploreJobs.subtitles.women'))), `Missing honest subtitle in ${code}`);
      assert.ok(html.includes('href="/jobs?nearby=1"'), `Missing nearby link in ${code}`);
      assert.ok(html.includes('href="/jobs?discovery=flexible_inclusive"'), `Missing flexible_inclusive link in ${code}`);
      assert.ok(!/openings count|trending #1|top pick/i.test(html), `Unexpected fake ranking/count copy in ${code}`);
    }

    // Verify JobsPage handles all discovery query parameters honestly and clears q bug
    const jobsPageSrc = fs.readFileSync('frontend/src/features/jobs/pages/JobsPage.jsx', 'utf8');
    assert.ok(jobsPageSrc.includes("experience: searchParams.get('exp') || ''"), 'JobsPage must parse exp param');
    assert.ok(jobsPageSrc.includes("discovery: searchParams.get('discovery') || ''"), 'JobsPage must parse discovery param');
    assert.ok(jobsPageSrc.includes("exploreJobs.womenHonestNote"), 'JobsPage must display honest note for flexible_inclusive discovery');
    assert.ok(!jobsPageSrc.includes("updateParams({ exp: e.target.value, q: e.target.value"), 'exp dropdown must not clobber q');

    const jobServiceSrc = fs.readFileSync('frontend/src/features/jobs/services/jobService.js', 'utf8');
    assert.ok(jobServiceSrc.includes("if (expNorm === 'fresher')"), 'jobService must handle fresher experience filter');
    assert.ok(jobServiceSrc.includes("if (discovery === 'flexible_inclusive')"), 'jobService must handle flexible_inclusive discovery filter');
  } finally {
    await vite.close();
  }
});
