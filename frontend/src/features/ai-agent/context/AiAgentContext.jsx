import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/useAuth';

const AiAgentContext = createContext(null);

const NOOP = () => {};

const SAFE_FALLBACK_CTX = {
  isOpen: false,
  setIsOpen: NOOP,
  isExpanded: false,
  setIsExpanded: NOOP,
  messages: [],
  setMessages: NOOP,
  resetConversation: NOOP,
  responseLanguageOverride: '',
  setResponseLanguageOverride: NOOP,
  autoSpeak: false,
  setAutoSpeak: NOOP,
  isMuted: false,
  setIsMuted: NOOP,
  pageContext: null,
  registerPageContext: NOOP,
  unregisterPageContext: NOOP,
  applyFormSuggestions: () => ({ applied: [], skipped: [] }),
};

/**
 * Shared singleton AI Agent provider mounted once inside App.jsx.
 * Preserves conversation continuity across onboarding, workspace selection,
 * Job Seeker, Recruiter, Admin, and all authenticated routes, while clearing
 * all account-specific state immediately on logout or user switch.
 */
export function AiAgentProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState([]);
  const [responseLanguageOverride, setResponseLanguageOverride] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [pageContextMeta, setPageContextMeta] = useState(null);

  // Store the active page's imperative apply callback in a ref so React never re-renders unnecessarily
  const applyHandlerRef = useRef(null);
  const activeContextIdRef = useRef(null);
  const prevUserIdRef = useRef(userId);

  // Clear all account-specific agent context on logout or account switch
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId;
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      setMessages([]);
      setIsOpen(false);
      setIsExpanded(false);
      setResponseLanguageOverride('');
      setPageContextMeta(null);
      applyHandlerRef.current = null;
      activeContextIdRef.current = null;
    }
  }, [userId]);

  const resetConversation = useCallback(() => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setMessages([]);
  }, []);

  const registerPageContext = useCallback((ctx) => {
    if (!ctx || !ctx.id) return;
    activeContextIdRef.current = ctx.id;
    applyHandlerRef.current = typeof ctx.onApplySuggestions === 'function' ? ctx.onApplySuggestions : null;
    setPageContextMeta({
      id: ctx.id,
      route: ctx.route || '',
      pageTitle: ctx.pageTitle || '',
      step: ctx.step ?? null,
      stepLabel: ctx.stepLabel || '',
      fields: Array.isArray(ctx.fields) ? ctx.fields : [],
      currentValues: ctx.currentValues || {},
      hasApplyHandler: typeof ctx.onApplySuggestions === 'function',
    });
  }, []);

  const unregisterPageContext = useCallback((id) => {
    if (activeContextIdRef.current !== id) return;
    activeContextIdRef.current = null;
    applyHandlerRef.current = null;
    setPageContextMeta(null);
  }, []);

  const applyFormSuggestions = useCallback((suggestions) => {
    if (!applyHandlerRef.current || !Array.isArray(suggestions) || suggestions.length === 0) {
      return { applied: [], skipped: suggestions || [] };
    }
    return applyHandlerRef.current(suggestions);
  }, []);

  const value = useMemo(
    () => ({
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
      pageContext: pageContextMeta,
      registerPageContext,
      unregisterPageContext,
      applyFormSuggestions,
    }),
    [
      isOpen,
      isExpanded,
      messages,
      resetConversation,
      responseLanguageOverride,
      autoSpeak,
      isMuted,
      pageContextMeta,
      registerPageContext,
      unregisterPageContext,
      applyFormSuggestions,
    ]
  );

  return <AiAgentContext.Provider value={value}>{children}</AiAgentContext.Provider>;
}

export function useAiAgent() {
  const ctx = useContext(AiAgentContext);
  return ctx || SAFE_FALLBACK_CTX;
}

/**
 * Registers the current page's non-sensitive form schema, values, and apply callback
 * with the shared AI Agent. Cleans up automatically on unmount.
 */
export function useAiPageContext(config) {
  const { registerPageContext, unregisterPageContext } = useAiAgent();
  const applyRef = useRef(config?.onApplySuggestions);

  useEffect(() => {
    applyRef.current = config?.onApplySuggestions;
  }, [config?.onApplySuggestions]);

  const contextId = config?.id || '';
  const serialized = JSON.stringify({
    route: config?.route || '',
    pageTitle: config?.pageTitle || '',
    step: config?.step ?? null,
    stepLabel: config?.stepLabel || '',
    fields: config?.fields || [],
    currentValues: config?.currentValues || {},
    hasApply: typeof config?.onApplySuggestions === 'function',
  });

  useEffect(() => {
    if (!contextId) return undefined;
    const parsed = JSON.parse(serialized);
    registerPageContext({
      id: contextId,
      route: parsed.route,
      pageTitle: parsed.pageTitle,
      step: parsed.step,
      stepLabel: parsed.stepLabel,
      fields: parsed.fields,
      currentValues: parsed.currentValues,
      onApplySuggestions: parsed.hasApply
        ? (suggestions) => applyRef.current?.(suggestions)
        : undefined,
    });
    return undefined;
  }, [contextId, serialized, registerPageContext]);

  useEffect(() => {
    if (!contextId) return undefined;
    return () => unregisterPageContext(contextId);
  }, [contextId, unregisterPageContext]);
}
