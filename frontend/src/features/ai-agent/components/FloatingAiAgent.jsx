import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useSpeechRecognition } from '../../../shared/hooks/useSpeechRecognition';
import { useWorkspaceRole } from '../../../shared/hooks/useWorkspaceRole';
import { useAiAgent } from '../context/AiAgentContext';
import { checkAiBackendStatus } from '../services/aiService';
import { authenticatedApiFetch } from '../../../config/api';
import { runUniversalAgentTurn } from '../services/universalAgentService';
import {
  fetchJobCatalogues,
  fetchJobDetail,
} from '../../jobs/services/jobService';
import { fetchWorkerRecommendations } from '../../jobs/services/matchingService';
import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { fetchMyResumes } from '../../applications/services/resumeService';
import { cn } from '../../../shared/utils/cn';
import { mergeTranscriptIntoQuery } from '../../../shared/utils/speechRecognition';
import {
  AI_VOICE_LANGUAGES,
  getAvailableSynthesisVoices,
  isSpeechSynthesisSupported,
  playSixLanguageSpeech,
  stopActiveSpeech,
} from '../../../shared/utils/voiceSupport';

const SEEKER_PROMPT_KEYS = [
  { key: 'aiAgent.seekerPrompts.p1', fallback: 'Find jobs matching my skills' },
  { key: 'aiAgent.seekerPrompts.p2', fallback: 'Find nearby jobs within 100 km' },
  { key: 'aiAgent.seekerPrompts.p3', fallback: 'What skills am I missing?' },
  { key: 'aiAgent.seekerPrompts.p4', fallback: 'How can I improve my profile?' },
];

const RECRUITER_PROMPT_KEYS = [
  {
    key: 'aiAgent.recruiterPrompts.p1',
    fallback: 'Draft a delivery driver job in Hyderabad paying 20000 INR monthly',
  },
  { key: 'aiAgent.recruiterPrompts.p2', fallback: 'Check my recruitment contact inbox' },
  {
    key: 'aiAgent.recruiterPrompts.p3',
    fallback: 'What salary and shift checks avoid listing warnings?',
  },
  { key: 'aiAgent.recruiterPrompts.p4', fallback: 'How does recruiter verification work?' },
];

const ADMIN_PROMPT_KEYS = [
  { key: 'aiAgentV2.adminPrompts.p1', fallback: 'Explain recruiter verification rules' },
  { key: 'aiAgentV2.adminPrompts.p2', fallback: 'Check my notifications' },
  { key: 'aiAgentV2.adminPrompts.p3', fallback: 'How does job moderation work?' },
];

const ONBOARDING_PROMPT_KEYS = [
  { key: 'aiAgentV2.onboardingPrompts.p1', fallback: 'What should I enter here?' },
  { key: 'aiAgentV2.onboardingPrompts.p2', fallback: 'Explain this step in Telugu' },
  { key: 'aiAgentV2.onboardingPrompts.p3', fallback: 'I am a fresher. What should I select?' },
  { key: 'aiAgentV2.onboardingPrompts.p4', fallback: 'Help me write my professional introduction' },
];

const JOB_DETAIL_PROMPT_KEYS = [
  { key: 'aiAgent.jobDetailPrompts.p1', fallback: 'Explain this job’s requirements' },
  { key: 'aiAgent.jobDetailPrompts.p2', fallback: 'Help prepare my application' },
  { key: 'aiAgent.jobDetailPrompts.p3', fallback: 'Draft a short cover message' },
];

const PUBLIC_ONLY_PATHS = new Set(['/', '/login', '/register', '/forgot-password', '/reset-password']);

function buildGreeting(activeRole, pageContext, jobTitle, t) {
  if (pageContext?.route === '/onboarding' && pageContext?.step && pageContext.step <= 5) {
    return t(
      'aiAgentV2.greetingOnboarding',
      'I can help you complete Step {step} ({label}). Ask what to enter, request an explanation in any of the 6 languages, or ask me to draft an editable intro.',
      { step: pageContext.step, label: pageContext.stepLabel || `Step ${pageContext.step}` }
    );
  }
  if (activeRole === 'RECRUITER') {
    return t(
      'aiAgent.greetingRecruiter',
      'Ask me to draft a job description from quick notes, check missing salary or shift details, or review hiring steps.'
    );
  }
  if (activeRole === 'ADMIN') {
    return t(
      'aiAgent.greetingAdmin',
      'Ask quick questions about WORKSPHERE moderation, verification rules, or job search workflows.'
    );
  }
  if (jobTitle) {
    return t(
      'aiAgent.greetingJob',
      'Viewing "{title}". Ask me to explain requirements, check readiness, or draft a cover message—or search for other roles.',
      { title: jobTitle }
    );
  }
  return t(
    'aiAgent.greetingSeeker',
    'Ask me to find matching jobs, spot skill gaps, improve your profile, or prepare applications.'
  );
}

/**
 * Single shared WORKSPHERE Universal AI Agent.
 * Persists conversation across onboarding, workspace selection, and all authenticated
 * workspaces; supports 6 languages, honest voice capabilities, live allowlisted tools,
 * confirmation-gated actions, and reviewable form-filling suggestions.
 */
export function FloatingAiAgent() {
  const { user } = useAuth();
  const { activeRole } = useWorkspaceRole();
  const { language, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  const {
    isOpen,
    setIsOpen,
    isExpanded,
    setIsExpanded,
    messages,
    setMessages,
    resetConversation,
    responseLanguageOverride,
    setResponseLanguageOverride,
    autoSpeak,
    setAutoSpeak,
    isMuted,
    setIsMuted,
    pageContext,
    applyFormSuggestions,
  } = useAiAgent();

  const userId = user?.id ?? null;
  const isOnPublicAuthRoute = PUBLIC_ONLY_PATHS.has(location.pathname);

  const jobDetailMatch = useMemo(() => {
    const match = location.pathname.match(/^\/jobs\/([^/]+)$/);
    return match ? match[1] : null;
  }, [location.pathname]);

  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [voiceNotice, setVoiceNotice] = useState('');
  const [availableVoices, setAvailableVoices] = useState([]);
  const [suggestionEdits, setSuggestionEdits] = useState({});
  const [pendingConfirm, setPendingConfirm] = useState(null);
  const [aiStatus, setAiStatus] = useState({
    checked: false,
    available: false,
    provider: null,
    message: '',
  });
  const [contextData, setContextData] = useState({
    catalogues: { skills: [], categories: [] },
    workerContext: null,
    recommendations: [],
    resumes: [],
    currentJob: null,
  });

  const scrollRef = useRef(null);
  const roleKey = activeRole || 'JOB_SEEKER';
  const effectiveLang = responseLanguageOverride || language || 'en';

  const currentMessages = useMemo(() => {
    if (Array.isArray(messages) && messages.length > 0) return messages;
    return [
      {
        id: 'welcome',
        role: 'assistant',
        content: buildGreeting(roleKey, pageContext, contextData.currentJob?.title, t),
        source: 'SYSTEM',
        suggestedActions: [],
        formSuggestions: [],
      },
    ];
  }, [messages, roleKey, pageContext, contextData.currentJob?.title, t]);

  const handleVoiceTranscript = useCallback((spokenText, meta) => {
    if (!spokenText) return;
    if (meta?.isFinal) {
      setInputValue((prev) => mergeTranscriptIntoQuery(prev, spokenText, { append: false }));
    } else {
      setInputValue(spokenText);
    }
  }, []);

  const speech = useSpeechRecognition({
    onResult: handleVoiceTranscript,
    continuous: false,
    interimResults: true,
  });

  // Sync speech recognition locale with agent's active response language
  const prevSpeechOverrideRef = useRef('');
  useEffect(() => {
    if (prevSpeechOverrideRef.current !== responseLanguageOverride) {
      prevSpeechOverrideRef.current = responseLanguageOverride;
      speech.setSpeechLang?.(responseLanguageOverride || '');
    }
  }, [responseLanguageOverride, speech]);

  // Load real browser TTS voices honestly
  useEffect(() => {
    if (!isSpeechSynthesisSupported()) return undefined;
    const syncVoices = () => {
      setAvailableVoices(getAvailableSynthesisVoices());
    };
    syncVoices();
    const synth = window.speechSynthesis;
    if (typeof synth?.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', syncVoices);
      return () => synth.removeEventListener('voiceschanged', syncVoices);
    }
    return undefined;
  }, []);

  const stopSpeaking = useCallback(() => {
    stopActiveSpeech();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
  }, []);

  const speakMessage = useCallback(
    async (msgId, text, langTag) => {
      if (isMuted) return;
      const targetLang = langTag || effectiveLang;
      const allowBackend = Boolean(userId && !isPrototypeId(userId));
      setVoiceNotice('');

      const result = await playSixLanguageSpeech({
        text,
        language: targetLang,
        voices: availableVoices,
        allowBackendFallback: allowBackend,
        apiFetch: allowBackend ? authenticatedApiFetch : null,
        onStart: ({ source }) => {
          setIsSpeaking(true);
          setSpeakingMsgId(msgId);
          if (source === 'BACKEND_TTS') {
            setVoiceNotice(t('aiAgentV2.speakingViaAi', 'Speaking via Gemini AI voice...'));
          }
        },
        onEnd: () => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
          setVoiceNotice('');
        },
        onError: () => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
        },
      });

      if (!result.ok && result.reason !== 'ABORTED') {
        const langMeta = AI_VOICE_LANGUAGES.find((l) => l.tag === targetLang);
        setVoiceNotice(
          result.message ||
            t('aiAgentV2.voiceUnavailableForLang', 'No native browser voice installed for {lang}. Text chat remains available.', {
              lang: langMeta?.label || targetLang.toUpperCase(),
            })
        );
      }
    },
    [availableVoices, effectiveLang, isMuted, t, userId]
  );

  // Check AI backend status lazily when opened
  useEffect(() => {
    if (!isOpen || !userId || isPrototypeId(userId)) return undefined;
    let active = true;
    const controller = new AbortController();

    checkAiBackendStatus(controller.signal)
      .then((res) => {
        if (active) setAiStatus({ checked: true, ...res });
      })
      .catch(() => {
        if (active) {
          setAiStatus({
            checked: true,
            available: false,
            provider: null,
            message: t(
              'aiAgent.statusFallbackNote',
              'Cloud AI provider is not configured. Using local WORKSPHERE assistant.'
            ),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [isOpen, userId, t]);

  // Load role & job context lazily when opened
  useEffect(() => {
    if (!isOpen || !userId) return undefined;
    let active = true;

    Promise.all([
      fetchJobCatalogues().catch(() => ({ skills: [], categories: [] })),
      roleKey === 'JOB_SEEKER'
        ? fetchWorkerRecommendations(userId, 6).catch(() => ({ context: null, recommendations: [] }))
        : Promise.resolve({ context: null, recommendations: [] }),
      roleKey === 'JOB_SEEKER'
        ? fetchMyResumes(userId).catch(() => [])
        : Promise.resolve([]),
      jobDetailMatch
        ? fetchJobDetail(jobDetailMatch, userId).catch(() => null)
        : Promise.resolve(null),
    ]).then(([cats, recRes, resumes, detailRes]) => {
      if (!active) return;
      setContextData({
        catalogues: {
          skills: cats?.skills || [],
          categories: cats?.categories || [],
        },
        workerContext: recRes?.context || null,
        recommendations: recRes?.recommendations || [],
        resumes: resumes || [],
        currentJob: detailRes?.job || null,
      });
    });

    return () => {
      active = false;
    };
  }, [isOpen, userId, roleKey, jobDetailMatch]);

  // Escape minimizes drawer cleanly
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        speech.stopListening?.();
        stopSpeaking();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, speech, stopSpeaking, setIsOpen]);

  // Auto-scroll on message changes
  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isOpen, currentMessages.length, isSending]);

  // Only show for authenticated users outside public auth/landing pages
  if (!userId || isOnPublicAuthRoute) return null;

  const effectiveAiStatus = isPrototypeId(userId)
    ? {
        checked: true,
        available: false,
        provider: null,
        message: t('aiAgent.statusDemo', 'Local rule-based assistant active for demo session.'),
      }
    : aiStatus;

  const quickPrompts = (
    pageContext?.route === '/onboarding' && pageContext?.step && pageContext.step <= 5
      ? ONBOARDING_PROMPT_KEYS
      : roleKey === 'ADMIN'
      ? ADMIN_PROMPT_KEYS
      : roleKey === 'RECRUITER'
      ? RECRUITER_PROMPT_KEYS
      : contextData.currentJob
      ? JOB_DETAIL_PROMPT_KEYS
      : SEEKER_PROMPT_KEYS
  ).map((item) => t(item.key, item.fallback));

  const roleBadgeLabel =
    pageContext?.route === '/onboarding'
      ? pageContext?.stepLabel || `Step ${pageContext?.step || 1}`
      : roleKey === 'RECRUITER'
      ? t('aiAgent.roleRecruiter', 'Recruiter')
      : roleKey === 'ADMIN'
      ? t('aiAgent.roleAdmin', 'Admin')
      : t('aiAgent.roleSeeker', 'Job Seeker');

  const handleToggleOpen = () => {
    if (isOpen) {
      speech.stopListening?.();
      stopSpeaking();
    }
    setIsOpen((prev) => !prev);
  };

  const handleResetChat = () => {
    stopSpeaking();
    setPendingConfirm(null);
    setSuggestionEdits({});
    setVoiceNotice('');
    resetConversation();
  };

  const handleExecuteAction = (action) => {
    if (!action) return;
    if (action.requiresConfirmation) {
      setPendingConfirm(action);
      return;
    }
    if (action.target) {
      navigate(action.target);
      setIsOpen(false);
    }
  };

  const handleApplySuggestion = (msgId, suggestion) => {
    const editKey = `${msgId}:${suggestion.field}`;
    const finalValue = Object.prototype.hasOwnProperty.call(suggestionEdits, editKey)
      ? suggestionEdits[editKey]
      : suggestion.value;
    const res = applyFormSuggestions([{ ...suggestion, value: finalValue }]);
    if (res?.applied?.includes(suggestion.field)) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                appliedFields: Array.from(new Set([...(m.appliedFields || []), suggestion.field])),
              }
            : m
        )
      );
    }
  };

  const handleApplyAllSuggestions = (msgId, suggestions) => {
    const payload = suggestions
      .map((s) => {
        const editKey = `${msgId}:${s.field}`;
        const finalValue = Object.prototype.hasOwnProperty.call(suggestionEdits, editKey)
          ? suggestionEdits[editKey]
          : s.value;
        return { ...s, value: finalValue };
      });
    const res = applyFormSuggestions(payload);
    if (res?.applied?.length) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                appliedFields: Array.from(new Set([...(m.appliedFields || []), ...res.applied])),
              }
            : m
        )
      );
    }
  };

  const handleDismissSuggestions = (msgId) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, formSuggestions: [] } : m))
    );
  };

  const handleSend = async (promptOverride) => {
    const query = (promptOverride ?? inputValue).trim();
    if (!query || isSending) return;

    if (speech.isListening) {
      speech.stopListening?.();
    }
    stopSpeaking();
    setVoiceNotice('');

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: query,
    };

    const nextHistory = [...currentMessages, userMsg];
    setInputValue('');
    setIsSending(true);
    setMessages((prev) => {
      const base =
        Array.isArray(prev) && prev.length > 0
          ? prev
          : [
              {
                id: 'welcome',
                role: 'assistant',
                content: buildGreeting(roleKey, pageContext, contextData.currentJob?.title, t),
                source: 'SYSTEM',
                suggestedActions: [],
                formSuggestions: [],
              },
            ];
      return [...base, userMsg];
    });

    try {
      const reply = await runUniversalAgentTurn({
        prompt: query,
        history: nextHistory,
        activeRole: roleKey,
        userId,
        uiLanguage: language,
        responseLanguageOverride,
        aiAvailable: effectiveAiStatus.available,
        pageContext,
        workerContext: contextData.workerContext,
        recommendations: contextData.recommendations,
        currentJob: contextData.currentJob,
        resumes: contextData.resumes,
        catalogues: contextData.catalogues,
      });

      const assistantId = `a-${Date.now()}`;
      const assistantMsg = {
        id: assistantId,
        role: 'assistant',
        content: reply.text,
        source: reply.source || 'LOCAL_ASSISTANT',
        responseLanguage: reply.responseLanguage || effectiveLang,
        providerUnavailableNote: Boolean(reply.providerUnavailableNote),
        suggestedActions: reply.suggestedActions || [],
        formSuggestions: reply.formSuggestions || [],
        appliedFields: [],
        results: reply.results || [],
      };

      setMessages((prev) => [...(prev || []), assistantMsg]);

      if (autoSpeak && !isMuted && reply.text) {
        speakMessage(assistantId, reply.text, reply.responseLanguage || effectiveLang);
      }
    } catch (err) {
      const errMsg = {
        id: `e-${Date.now()}`,
        role: 'assistant',
        content:
          err?.message ||
          t('aiAgent.errorFallback', 'Assistant request could not complete right now. Please try again.'),
        source: 'ERROR',
        suggestedActions: [],
        formSuggestions: [],
      };
      setMessages((prev) => [...(prev || []), errMsg]);
    } finally {
      setIsSending(false);
    }
  };

  const getSourceBadge = (source) => {
    if (source === 'LIVE_AI') {
      return { label: t('aiAgentV2.sourceLiveAi', 'Live AI (Gemini)'), cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' };
    }
    if (source === 'LIVE_AGENT_TOOL') {
      return { label: t('aiAgentV2.sourceLiveTool', 'Live tool'), cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30' };
    }
    if (source === 'LOCAL_ASSISTANT') {
      return { label: t('aiAgentV2.sourceFallback', 'Rule-based fallback'), cls: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30' };
    }
    return null;
  };

  return (
    <div data-floating-ai-agent className="fixed bottom-4 end-4 z-40 sm:bottom-5 sm:end-5">
      {isOpen ? (
        <section
          aria-label={t('aiAgent.title', 'WORKSPHERE AI Agent')}
          className={cn(
            'mb-3 flex flex-col overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] shadow-xl transition-all',
            isExpanded
              ? 'max-h-[min(86vh,700px)] w-[min(calc(100vw-2rem),520px)]'
              : 'max-h-[min(78vh,540px)] w-[min(calc(100vw-2rem),390px)]'
          )}
        >
          {/* Header */}
          <div className="flex flex-col gap-1.5 border-b border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ws-accent-soft)] text-[var(--ws-accent-text)]">
                  <Bot className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="truncate text-xs font-semibold text-[var(--ws-text)]">
                      {t('aiAgent.title', 'WORKSPHERE AI Agent')}
                    </h2>
                    <span className="rounded border border-[var(--ws-border)] bg-[var(--ws-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ws-text-secondary)]">
                      {roleBadgeLabel}
                    </span>
                  </div>
                  <p className="truncate text-[10px] text-[var(--ws-text-muted)]">
                    {effectiveAiStatus.available
                      ? t('aiAgent.statusLive', 'AI planning + live tools')
                      : effectiveAiStatus.checked
                      ? t('aiAgent.statusLocal', 'Live tools · Cloud AI unconfigured')
                      : t('aiAgent.statusChecking', 'Checking agent status...')}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!isMuted) stopSpeaking();
                    setIsMuted((prev) => !prev);
                  }}
                  aria-label={
                    isMuted
                      ? t('aiAgentV2.unmuteAria', 'Unmute voice playback')
                      : t('aiAgentV2.muteAria', 'Mute voice playback')
                  }
                  title={
                    isMuted
                      ? t('aiAgentV2.unmuteAria', 'Unmute voice playback')
                      : t('aiAgentV2.muteAria', 'Mute voice playback')
                  }
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--ws-surface-muted)] cursor-pointer',
                    isMuted ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
                  )}
                >
                  {isMuted ? <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsExpanded((prev) => !prev)}
                  aria-label={
                    isExpanded
                      ? t('aiAgentV2.restoreAria', 'Restore panel size')
                      : t('aiAgentV2.expandAria', 'Expand agent panel')
                  }
                  title={
                    isExpanded
                      ? t('aiAgentV2.restoreAria', 'Restore panel size')
                      : t('aiAgentV2.expandAria', 'Expand agent panel')
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-muted)] hover:text-[var(--ws-text)] cursor-pointer"
                >
                  {isExpanded ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  onClick={handleResetChat}
                  aria-label={t('aiAgent.resetAria', 'Reset conversation')}
                  title={t('aiAgent.resetAria', 'Reset conversation')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-muted)] hover:text-[var(--ws-text)] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    speech.stopListening?.();
                    stopSpeaking();
                    setIsOpen(false);
                  }}
                  aria-label={t('aiAgent.minimizeAria', 'Minimize agent')}
                  title={t('aiAgent.minimize', 'Minimize')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-muted)] hover:text-[var(--ws-text)] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Language Override & Auto-Speak Toolbar */}
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <select
                value={responseLanguageOverride}
                onChange={(e) => setResponseLanguageOverride(e.target.value)}
                aria-label={t('aiAgentV2.responseLangAria', 'AI response language')}
                className="rounded border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ws-text-secondary)] focus:border-[var(--ws-accent)] focus:outline-none"
              >
                <option value="">
                  {t('aiAgentV2.autoLang', 'Auto (Site)')} ({(language || 'en').toUpperCase()})
                </option>
                {AI_VOICE_LANGUAGES.map((langOpt) => (
                  <option key={langOpt.tag} value={langOpt.tag}>
                    {langOpt.nativeName} ({langOpt.tag.toUpperCase()})
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-pressed={autoSpeak}
                onClick={() => setAutoSpeak((prev) => !prev)}
                className={cn(
                  'rounded border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer',
                  autoSpeak
                    ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-soft)] text-[var(--ws-accent-text)]'
                    : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
                )}
              >
                {autoSpeak
                  ? t('aiAgentV2.autoSpeakOn', 'Auto-speak on')
                  : t('aiAgentV2.autoSpeakOff', 'Auto-speak off')}
              </button>
            </div>
          </div>

          {/* Messages Stream */}
          <div ref={scrollRef} className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3 text-xs">
            {currentMessages.map((msg) => {
              const isUser = msg.role === 'user';
              const badge = !isUser ? getSourceBadge(msg.source) : null;
              const isMsgSpeaking = isSpeaking && speakingMsgId === msg.id;
              const suggestions = Array.isArray(msg.formSuggestions) ? msg.formSuggestions : [];
              const appliedSet = new Set(msg.appliedFields || []);

              return (
                <div
                  key={msg.id}
                  className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}
                >
                  <div
                    className={cn(
                      'max-w-[90%] whitespace-pre-line rounded-lg px-3 py-2 leading-relaxed',
                      isUser
                        ? 'bg-[var(--ws-accent)] text-[var(--ws-accent-contrast)]'
                        : 'border border-[var(--ws-border-subtle)] bg-[var(--ws-surface-subtle)] text-[var(--ws-text)]'
                    )}
                  >
                    {!isUser && (badge || msg.id !== 'welcome') ? (
                      <div className="mb-1 flex items-center justify-between gap-2">
                        {badge ? (
                          <span className={cn('rounded border px-1.5 py-0.5 text-[9px] font-semibold', badge.cls)}>
                            {badge.label}
                          </span>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            isMsgSpeaking
                              ? stopSpeaking()
                              : speakMessage(msg.id, msg.content, msg.responseLanguage || effectiveLang)
                          }
                          aria-label={
                            isMsgSpeaking
                              ? t('aiAgentV2.stopSpeakingAria', 'Stop speaking')
                              : t('aiAgentV2.speakAria', 'Read aloud')
                          }
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-muted)] hover:text-[var(--ws-text)] cursor-pointer"
                        >
                          {isMsgSpeaking ? <Square className="h-3 w-3" aria-hidden="true" /> : <Volume2 className="h-3 w-3" aria-hidden="true" />}
                        </button>
                      </div>
                    ) : null}

                    {msg.content}

                    {msg.results?.length > 0 ? (
                      <div className="mt-2 space-y-1 border-t border-[var(--ws-border-subtle)] pt-1.5">
                        {msg.results.map((job) => (
                          <button
                            key={job.id}
                            type="button"
                            className="block text-start text-xs font-medium text-[var(--ws-accent-text)] underline cursor-pointer"
                            onClick={() => {
                              navigate(`/jobs/${job.id}`);
                              setIsOpen(false);
                            }}
                          >
                            {job.title}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {/* Reviewable Form-Filling Suggestion Cards */}
                    {suggestions.length > 0 && pageContext?.hasApplyHandler ? (
                      <div className="mt-2.5 space-y-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-2">
                        <p className="text-[10px] font-medium text-[var(--ws-text-muted)]">
                          {t('aiAgentV2.reviewBeforeApply', 'Review or edit before applying to the form.')}
                        </p>
                        {suggestions.map((s) => {
                          const editKey = `${msg.id}:${s.field}`;
                          const isApplied = appliedSet.has(s.field);
                          const displayVal = Object.prototype.hasOwnProperty.call(suggestionEdits, editKey)
                            ? suggestionEdits[editKey]
                            : Array.isArray(s.value)
                            ? s.value.join(', ')
                            : String(s.value);
                          return (
                            <div key={s.field} className="space-y-1 border-t border-[var(--ws-border-subtle)] pt-1.5 first:border-t-0 first:pt-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold text-[var(--ws-text)]">
                                  {s.label}
                                </span>
                                {isApplied ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                    {t('aiAgentV2.appliedBadge', 'Applied')}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleApplySuggestion(msg.id, s)}
                                    className="rounded bg-[var(--ws-accent)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ws-accent-contrast)] hover:opacity-90 cursor-pointer"
                                  >
                                    {t('aiAgentV2.applySuggestion', 'Apply Suggestion')}
                                  </button>
                                )}
                              </div>
                              <input
                                type="text"
                                value={displayVal}
                                disabled={isApplied}
                                onChange={(e) =>
                                  setSuggestionEdits((prev) => ({
                                    ...prev,
                                    [editKey]: e.target.value,
                                  }))
                                }
                                className="w-full rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-2 py-1 text-[11px] text-[var(--ws-text)] disabled:opacity-60"
                              />
                              {s.reason ? (
                                <p className="text-[10px] text-[var(--ws-text-muted)]">{s.reason}</p>
                              ) : null}
                            </div>
                          );
                        })}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleDismissSuggestions(msg.id)}
                            className="text-[10px] font-medium text-[var(--ws-text-muted)] hover:underline cursor-pointer"
                          >
                            {t('aiAgentV2.dismiss', 'Dismiss')}
                          </button>
                          {suggestions.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => handleApplyAllSuggestions(msg.id, suggestions)}
                              className="rounded bg-[var(--ws-accent)] px-2.5 py-1 text-[10px] font-semibold text-[var(--ws-accent-contrast)] hover:opacity-90 cursor-pointer"
                            >
                              {t('aiAgentV2.applyAll', 'Apply All Suggestions')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {/* Action buttons */}
                    {msg.suggestedActions?.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2 border-t border-[var(--ws-border-subtle)] pt-1.5">
                        {msg.suggestedActions.map((act, idx) => (
                          <button
                            key={`${act.type}-${idx}`}
                            type="button"
                            onClick={() => handleExecuteAction(act)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ws-accent-text)] hover:underline cursor-pointer"
                          >
                            {act.label}
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {isSending ? (
              <div className="flex items-start">
                <div className="rounded-lg border border-[var(--ws-border-subtle)] bg-[var(--ws-surface-subtle)] px-3 py-2 text-xs text-[var(--ws-text-muted)]">
                  {t('aiAgentV2.processing', 'Thinking & checking tools...')}
                </div>
              </div>
            ) : null}

            {/* Confirmation Dialog Card for consequential actions */}
            {pendingConfirm ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px]">
                <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('aiAgentV2.confirmActionTitle', 'Confirmation Required')}
                </div>
                <p className="mt-1 text-[var(--ws-text-secondary)]">
                  {pendingConfirm.confirmationSummary || pendingConfirm.label}
                </p>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingConfirm(null)}
                    className="rounded border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 py-1 text-[10px] font-medium cursor-pointer"
                  >
                    {t('aiAgentV2.cancelBtn', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = pendingConfirm.target;
                      setPendingConfirm(null);
                      if (target) {
                        navigate(target);
                        setIsOpen(false);
                      }
                    }}
                    className="rounded bg-[var(--ws-accent)] px-2.5 py-1 text-[10px] font-semibold text-[var(--ws-accent-contrast)] cursor-pointer"
                  >
                    {t('aiAgentV2.confirmActionBtn', 'Confirm & Proceed')}
                  </button>
                </div>
              </div>
            ) : null}

            {/* Quick Prompts */}
            {currentMessages.length <= 1 ? (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--ws-text-muted)]">
                  {t('aiAgent.tryAsking', 'Try asking')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {quickPrompts.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSend(q)}
                      className="rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 py-1 text-start text-[11px] text-[var(--ws-text-secondary)] hover:border-[var(--ws-accent)] hover:text-[var(--ws-accent-text)] cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Listening / Speaking / Voice Status Bar */}
          {speech.isListening || isSpeaking || speech.errorMessage || voiceNotice ? (
            <div className="flex items-center justify-between gap-2 border-t border-[var(--ws-border-subtle)] bg-[var(--ws-surface-subtle)] px-3 py-1.5 text-[11px] text-[var(--ws-text-muted)]">
              <span className="min-w-0 truncate">
                {speech.isListening
                  ? t('aiAgent.listening', 'Listening... speak your question or search request.')
                  : isSpeaking
                  ? t('aiAgentV2.speaking', 'Speaking...')
                  : voiceNotice || speech.errorMessage}
              </span>
              {isSpeaking ? (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="shrink-0 text-[10px] font-semibold text-[var(--ws-accent-text)] hover:underline cursor-pointer"
                >
                  {t('aiAgentV2.stopSpeakingAria', 'Stop speaking')}
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-1.5 border-t border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2.5"
          >
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={
                pageContext?.route === '/onboarding'
                  ? t('aiAgentV2.onboardingPrompts.p1', 'What should I enter here?')
                  : roleKey === 'RECRUITER'
                  ? t('aiAgent.placeholderRecruiter', 'Describe job notes or ask for hiring help...')
                  : t('aiAgent.placeholderSeeker', 'Ask about jobs, skills, profile, or applying...')
              }
              aria-label={t('aiAgent.messageInputAria', 'Message WORKSPHERE AI Agent')}
              className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 text-xs text-[var(--ws-text)] placeholder:text-[var(--ws-text-muted)] focus:border-[var(--ws-accent)] focus:outline-none"
            />
            {speech.isSupported ? (
              <button
                type="button"
                onClick={() =>
                  speech.isListening ? speech.stopListening?.() : speech.startListening?.()
                }
                aria-label={
                  speech.isListening
                    ? t('aiAgent.stopVoiceAria', 'Stop voice input')
                    : t('aiAgent.startVoiceAria', 'Start voice input')
                }
                aria-pressed={speech.isListening}
                className={cn(
                  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-[background-color,border-color,color] duration-[180ms] ease-out cursor-pointer',
                  speech.isListening
                    ? 'border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] text-[var(--ws-danger-text)]'
                    : 'border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
                )}
              >
                {speech.isListening ? (
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            ) : null}
            <button
              type="submit"
              disabled={!inputValue.trim() || isSending}
              aria-label={t('aiAgent.sendAria', 'Send message')}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--ws-accent)] text-[var(--ws-accent-contrast)] transition-[opacity,background-color] duration-[180ms] ease-out hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleToggleOpen}
          aria-expanded={isOpen}
          aria-label={
            isOpen
              ? t('aiAgent.minimizeAria', 'Minimize WORKSPHERE AI Agent')
              : t('aiAgent.openAria', 'Open WORKSPHERE AI Agent')
          }
          className={cn(
            'inline-flex h-12 items-center gap-2 rounded-full border px-4 text-xs font-semibold shadow-[var(--ws-shadow-md)] transition-[transform,box-shadow,background-color,border-color,opacity] duration-[180ms] ease-out hover:-translate-y-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
            isOpen
              ? 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)]'
              : 'border-[var(--ws-accent)] bg-gradient-to-r from-[var(--ws-navy-900)] to-[var(--ws-accent)] text-[var(--ws-accent-contrast)] hover:opacity-95'
          )}
        >
          <Bot className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">
            {isOpen ? t('aiAgent.minimize', 'Minimize') : t('aiAgent.shortLabel', 'AI Agent')}
          </span>
        </button>
      </div>
    </div>
  );
}
