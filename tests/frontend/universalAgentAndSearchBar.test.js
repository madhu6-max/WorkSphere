import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('Part 1: Topbar removes duplicate global search bar while preserving dashboard search and utility controls', () => {
  const topbarSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/navigation/Topbar.jsx'), 'utf8');
  const dashboardSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/job-seeker/pages/DashboardPage.jsx'), 'utf8');

  // Topbar must not render a duplicate global job search bar or microphone control
  assert.equal(topbarSrc.includes('<SearchBar'), false);
  assert.equal(topbarSrc.includes('hideGlobalSearch'), false);
  assert.equal(topbarSrc.includes('enableVoiceSearch'), false);

  // Topbar preserves core utility controls
  assert.match(topbarSrc, /<ThemeToggle/);
  assert.match(topbarSrc, /<AccessibilityQuickMenu/);
  assert.match(topbarSrc, /<LanguageSelector/);
  assert.match(topbarSrc, /to="\/notifications"/);

  // Dashboard retains its own search bar, microphone, search button, and quick filters
  assert.match(dashboardSrc, /<SearchBar/);
  assert.match(dashboardSrc, /enableVoiceSearch/);
  assert.match(dashboardSrc, /Quick filters/);
});

test('Part 2: Single shared AI Agent instance mounted globally with logout cleanup and onboarding form context', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/app/App.jsx'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/ai-agent/context/AiAgentContext.jsx'), 'utf8');
  const onboardingSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/onboarding/pages/OnboardingPage.jsx'), 'utf8');
  const agentSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/ai-agent/components/FloatingAiAgent.jsx'), 'utf8');
  const dashboardLayoutSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/DashboardLayout.jsx'), 'utf8');
  const hubLayoutSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/HubLayout.jsx'), 'utf8');
  const onboardingLayoutSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/OnboardingLayout.jsx'), 'utf8');

  assert.ok(appSrc.includes('<AiAgentProvider>'));
  assert.ok(appSrc.includes('<FloatingAiAgent />'));
  assert.equal(dashboardLayoutSrc.includes('<FloatingAiAgent'), false);
  assert.equal(hubLayoutSrc.includes('<FloatingAiAgent'), false);
  assert.equal(onboardingLayoutSrc.includes('<FloatingAiAgent'), false);

  // Logout / user switch resets conversation & context
  assert.match(ctxSrc, /prevUserIdRef\.current !== userId/);
  assert.match(ctxSrc, /setMessages\(\[\]\)/);
  assert.match(ctxSrc, /setPageContextMeta\(null\)/);

  // Onboarding registers live form schema & safe apply handler
  assert.match(onboardingSrc, /useAiPageContext/);
  assert.match(onboardingSrc, /handleApplyAiSuggestions/);
  assert.match(agentSrc, /PUBLIC_ONLY_PATHS/);
  assert.match(agentSrc, /Apply Suggestion/);
  assert.match(agentSrc, /Confirmation Required/);
});

test('Part 2: All six locales have symmetric aiAgentV2 keys and non-empty strings', async () => {
  const langs = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];
  const loaded = {};
  for (const l of langs) {
    const mod = await import(`../../frontend/src/i18n/locales/${l}.js`);
    const obj = mod[l] || mod.default || Object.values(mod)[0];
    assert.ok(obj?.aiAgentV2, `Missing aiAgentV2 in ${l}`);
    loaded[l] = obj.aiAgentV2;
  }

  function flatten(o, prefix = '') {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v, key));
      else out[key] = v;
    }
    return out;
  }

  const enKeys = Object.keys(flatten(loaded.en)).sort();
  for (const l of langs) {
    const flat = flatten(loaded[l]);
    assert.deepEqual(Object.keys(flat).sort(), enKeys, `aiAgentV2 key mismatch in ${l}`);
    for (const [k, v] of Object.entries(flat)) {
      assert.ok(typeof v === 'string' && v.trim().length > 0, `Empty aiAgentV2.${k} in ${l}`);
    }
  }
});

test('Part 2: Language detection, strict exact-language voice selection, and 6-language onboarding replies', async () => {
  const vite = await createServer({
    root: path.join(ROOT, 'frontend'),
    configFile: path.join(ROOT, 'frontend/vite.config.js'),
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const voice = await vite.ssrLoadModule('/src/shared/utils/voiceSupport.js');
    const agent = await vite.ssrLoadModule('/src/features/ai-agent/services/universalAgentService.js');

    // Explicit override & mixed-language script detection
    assert.equal(voice.detectRequestedResponseLanguage('Explain this field in Telugu.', 'en'), 'te');
    assert.equal(voice.detectRequestedResponseLanguage('ఈ ఫీల్డ్‌ను వివరించండి please', 'en'), 'te');
    assert.equal(voice.detectRequestedResponseLanguage('यह फील्ड explain करो', 'en'), 'hi');
    assert.equal(voice.detectRequestedResponseLanguage('இந்தப் புலத்தை விளக்கவும்', 'en'), 'ta');
    assert.equal(voice.detectRequestedResponseLanguage('ಈ ಕ್ಷೇತ್ರವನ್ನು ಕನ್ನಡದಲ್ಲಿ ವಿವರಿಸಿ', 'en'), 'kn');
    assert.equal(voice.detectRequestedResponseLanguage('ഈ ഫീൽഡ് മലയാളത്തിൽ വിശദീകരിക്കുക', 'en'), 'ml');
    assert.equal(voice.detectRequestedResponseLanguage('What should I enter here?', 'kn'), 'kn');

    // Strictly never substitute unrelated voice (English must NOT match Telugu)
    const mockVoices = [
      { name: 'Google US English', lang: 'en-US' },
      { name: 'Lekha Hindi', lang: 'hi-IN' },
    ];
    assert.equal(voice.findExactLanguageVoice('te', mockVoices), null);
    assert.equal(voice.findExactLanguageVoice('hi', mockVoices)?.lang, 'hi-IN');
    assert.equal(voice.findExactLanguageVoice('en', mockVoices)?.lang, 'en-US');

    // Real example prompts in all 6 languages on Onboarding Step 3 (Background)
    const questions = [
      { lang: 'en', q: 'I am a fresher. What should I select?' },
      { lang: 'hi', q: 'मैं फ्रेशर हूँ। मुझे क्या चुनना चाहिए?' },
      { lang: 'te', q: 'నేను ఫ్రెషర్‌ను. ఏమి ఎంచుకోవాలి?' },
      { lang: 'ta', q: 'நான் புதியவர். எதைத் தேர்ந்தெடுக்க வேண்டும்?' },
      { lang: 'kn', q: 'ನಾನು ಫ್ರೆಷರ್. ಏನು ಆಯ್ಕೆ ಮಾಡಬೇಕು?' },
      { lang: 'ml', q: 'ഞാൻ ഫ്രഷർ ആണ്. എന്ത് തിരഞ്ഞെടുക്കണം?' },
    ];

    for (const item of questions) {
      const reply = await agent.runUniversalAgentTurn({
        prompt: item.q,
        activeRole: 'JOB_SEEKER',
        userId: 'proto-worker-rahul',
        uiLanguage: item.lang,
        aiAvailable: false,
        pageContext: {
          route: '/onboarding',
          step: 3,
          stepLabel: 'Background',
          fields: [{ key: 'experienceBand', label: 'Experience level', type: 'select' }, { key: 'bio', label: 'Bio', type: 'textarea' }],
          currentValues: { educationLevel: 'SECONDARY', experienceBand: 'FRESHER' },
        },
      });
      assert.equal(reply.source, 'LOCAL_ASSISTANT');
      assert.equal(reply.providerUnavailableNote, true);
      assert.equal(reply.responseLanguage, item.lang);
      assert.ok(reply.text.length > 15, `Reply too short for ${item.lang}`);
      assert.ok(reply.formSuggestions.some((s) => s.field === 'experienceBand' && s.value === 'FRESHER'), `Missing FRESHER suggestion for ${item.lang}`);
    }

    // Nearby jobs tool must NOT grab GPS silently and must route safely
    const nearbyReply = await agent.runUniversalAgentTurn({
      prompt: 'Find nearby jobs within 500 km',
      activeRole: 'JOB_SEEKER',
      userId: 'proto-worker-rahul',
      uiLanguage: 'en',
      aiAvailable: false,
    });
    assert.equal(nearbyReply.source, 'LIVE_AGENT_TOOL');
    assert.equal(nearbyReply.suggestedActions[0].target, '/jobs/nearby');

    // Both Universal AI Agent and Recruitment Contact Agent share unified 6-language voice helper
    const contactSrc = fs.readFileSync(
      path.join(ROOT, 'frontend/src/features/recruitment-contact/components/RecruitmentContactAssistant.jsx'),
      'utf8'
    );
    const floatingSrc = fs.readFileSync(
      path.join(ROOT, 'frontend/src/features/ai-agent/components/FloatingAiAgent.jsx'),
      'utf8'
    );
    assert.match(contactSrc, /playSixLanguageSpeech/);
    assert.match(contactSrc, /stopActiveSpeech/);
    assert.match(floatingSrc, /playSixLanguageSpeech/);
    assert.match(floatingSrc, /stopActiveSpeech/);

    // Verify playSixLanguageSpeech strictly refuses English voice for Indian languages
    for (const indicLang of ['hi', 'te', 'ta', 'kn', 'ml']) {
      const noFallback = await voice.playSixLanguageSpeech({
        text: 'test',
        language: indicLang,
        voices: [{ name: 'Microsoft David', lang: 'en-US' }],
        allowBackendFallback: false,
      });
      assert.equal(noFallback.ok, false);
      assert.equal(noFallback.reason, 'NO_EXACT_BROWSER_VOICE');
      assert.equal(noFallback.source, 'NONE');
    }

    // Verify multilingual fallback intent classification without Gemini
    const aiMod = await vite.ssrLoadModule('/src/features/ai-agent/services/aiService.js');
    const discoveryPrompts = [
      { lang: 'en', q: 'Find remote part-time driver jobs' },
      { lang: 'hi', q: 'मुझे रिमोट ड्राइवर नौकरी खोजनी है' },
      { lang: 'te', q: 'నాకు రిమోట్ డ్రైవర్ ఉద్యోగం వెతకండి' },
      { lang: 'ta', q: 'தொலைதூர ஓட்டுநர் வேலை தேடு' },
      { lang: 'kn', q: 'ನನಗೆ ರಿಮೋಟ್ ಡ್ರೈವರ್ ಉದ್ಯೋಗ ಹುಡುಕಿ' },
      { lang: 'ml', q: 'എനിക്ക് റിമോട്ട് ഡ്രൈവർ ജോലി തിരയുക' },
    ];
    for (const dp of discoveryPrompts) {
      const r = await aiMod.runFloatingAssistantTurn({
        prompt: dp.q,
        activeRole: 'JOB_SEEKER',
        userId: 'proto-worker-rahul',
        language: dp.lang,
        aiAvailable: false,
      });
      assert.equal(r.source, 'LOCAL_ASSISTANT');
      assert.ok(r.action?.to?.startsWith('/jobs'), `Expected /jobs action for ${dp.lang}, got ${r.action?.to}`);
    }
  } finally {
    await vite.close();
  }
});
