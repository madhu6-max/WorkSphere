import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Compass,
  HelpCircle,
  Info,
  LifeBuoy,
  PlayCircle,
  RotateCcw,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { Input } from '../../../shared/components/common/Input';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { Select } from '../../../shared/components/common/Select';
import { TutorialModal } from '../components/TutorialModal';
import {
  getLocalizedFaqs,
  getLocalizedHelpCategories,
  getLocalizedTutorials,
  readTutorialProgress,
  saveTutorialProgress,
} from '../data/helpContent';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  fetchMySupportRequests,
  submitSupportRequest,
} from '../services/supportService';
import { cn } from '../../../shared/utils/cn';
import { formatDate, formatEnumLabel } from '../../../shared/utils/formatters';

function matchesRoleFilter(itemRoles = ['ALL'], filterKey = 'ALL') {
  if (filterKey === 'ALL') return true;
  if (itemRoles.includes('ALL')) return true;
  if (filterKey === 'DUAL') {
    return (
      itemRoles.includes('DUAL') ||
      itemRoles.includes('JOB_SEEKER') ||
      itemRoles.includes('RECRUITER')
    );
  }
  return itemRoles.includes(filterKey);
}

/**
 * Searchable Help Center, Interactive Tutorials, Categorized FAQs, and
 * Honest Contact/Support Request Builder (/help).
 */
export function HelpCenterPage() {
  const { user, profile, hasWorkerRole, hasRecruiterRole } = useAuth();
  const { t, language } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = user?.id ?? null;

  const initialCategory = searchParams.get('category') || 'ALL';
  const [activeTab, setActiveTab] = useState('guides');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);

  const defaultRoleFilter =
    hasWorkerRole && hasRecruiterRole
      ? 'DUAL'
      : hasRecruiterRole
      ? 'RECRUITER'
      : hasWorkerRole
      ? 'JOB_SEEKER'
      : 'ALL';
  const [roleFilter, setRoleFilter] = useState(defaultRoleFilter);

  // Interactive tutorial state persisted locally per user
  const [tutorialProgress, setTutorialProgress] = useState(() =>
    readTutorialProgress(userId)
  );
  const [activeTutorial, setActiveTutorial] = useState(null);
  const [activeArticleRef, setActiveArticleRef] = useState(null);

  // Accordion FAQ state
  const [openFaqIds, setOpenFaqIds] = useState({});

  // Support / Contact form state
  const [supportName, setSupportName] = useState(() => profile?.full_name || '');
  const [supportEmail, setSupportEmail] = useState(() => user?.email || '');
  const [supportTopic, setSupportTopic] = useState('getting-started');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportErrors, setSupportErrors] = useState({});
  const [preparedDraft, setPreparedDraft] = useState('');
  const [copiedFeedback, setCopiedFeedback] = useState('');
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [supportSubmitResult, setSupportSubmitResult] = useState(null);
  const [myTickets, setMyTickets] = useState([]);
  const [ticketsLoadedFor, setTicketsLoadedFor] = useState(null);
  const [ticketCapability, setTicketCapability] = useState({
    persistenceConfigured: true,
    emailRelayConfigured: false,
  });

  useEffect(() => {
    if (!userId || activeTab !== 'support') return undefined;
    let active = true;
    fetchMySupportRequests()
      .then((res) => {
        if (!active) return;
        setMyTickets(res.tickets || []);
        setTicketCapability({
          persistenceConfigured: res.persistenceConfigured,
          emailRelayConfigured: res.emailRelayConfigured,
        });
      })
      .catch(() => {})
      .finally(() => {
        if (active) setTicketsLoadedFor(userId);
      });
    return () => {
      active = false;
    };
  }, [userId, activeTab]);

  const ticketsLoading = Boolean(userId && activeTab === 'support' && ticketsLoadedFor !== userId);

  const updateProgress = (nextMap) => {
    setTutorialProgress(nextMap);
    saveTutorialProgress(userId, nextMap);
  };

  const handleTutorialStep = (tutorialId, stepIndex) => {
    const prev = tutorialProgress[tutorialId] || {};
    if (prev.status === 'COMPLETED') return;
    updateProgress({
      ...tutorialProgress,
      [tutorialId]: {
        status: 'IN_PROGRESS',
        stepIndex,
      },
    });
  };

  const handleSkipTutorial = (tutorialId) => {
    updateProgress({
      ...tutorialProgress,
      [tutorialId]: {
        status: 'SKIPPED',
        stepIndex: 0,
      },
    });
  };

  const handleCompleteTutorial = (tutorialId) => {
    updateProgress({
      ...tutorialProgress,
      [tutorialId]: {
        status: 'COMPLETED',
        completedAt: new Date().toISOString(),
      },
    });
  };

  const localizedCategories = useMemo(() => getLocalizedHelpCategories(t), [t]);
  const localizedTutorials = useMemo(() => getLocalizedTutorials(t), [t]);
  const localizedFaqs = useMemo(() => getLocalizedFaqs(t), [t]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return localizedCategories.filter((cat) => {
      if (selectedCategory !== 'ALL' && cat.id !== selectedCategory) return false;
      if (!matchesRoleFilter(cat.roles, roleFilter)) return false;
      if (!q) return true;
      return (
        cat.title.toLowerCase().includes(q) ||
        cat.summary.toLowerCase().includes(q) ||
        cat.articles.some(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.body.toLowerCase().includes(q)
        )
      );
    }).map((cat) => {
      const qLower = q;
      const articles = cat.articles.filter((a) => {
        if (!matchesRoleFilter(a.roles, roleFilter)) return false;
        if (!qLower) return true;
        return (
          cat.title.toLowerCase().includes(qLower) ||
          a.title.toLowerCase().includes(qLower) ||
          a.body.toLowerCase().includes(qLower)
        );
      });
      return { ...cat, articles };
    });
  }, [localizedCategories, searchQuery, selectedCategory, roleFilter]);

  const visibleTutorials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return localizedTutorials.filter((tut) => {
      if (selectedCategory !== 'ALL' && tut.topic !== selectedCategory) return false;
      if (!matchesRoleFilter(tut.roles, roleFilter)) return false;
      if (!q) return true;
      return (
        tut.title.toLowerCase().includes(q) ||
        tut.description.toLowerCase().includes(q) ||
        (tut.writtenGuide || '').toLowerCase().includes(q) ||
        tut.steps.some(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.detail.toLowerCase().includes(q)
        )
      );
    });
  }, [localizedTutorials, searchQuery, selectedCategory, roleFilter]);

  const activeArticleContext = useMemo(() => {
    if (!activeArticleRef) return null;
    const category = localizedCategories.find((c) => c.id === activeArticleRef.categoryId);
    const article = category?.articles.find((a) => a.id === activeArticleRef.articleId);
    if (!category || !article) return null;
    const related = category.articles.filter((a) => a.id !== article.id);
    return { category, article, related };
  }, [activeArticleRef, localizedCategories]);

  const completedTutorialsCount = localizedTutorials.filter(
    (tut) => tutorialProgress[tut.id]?.status === 'COMPLETED'
  ).length;
  const overallTutorialPct = Math.round(
    (completedTutorialsCount / localizedTutorials.length) * 100
  );

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return localizedFaqs.filter((faq) => {
      if (selectedCategory !== 'ALL' && faq.category !== selectedCategory) {
        return false;
      }
      if (!matchesRoleFilter(faq.roles, roleFilter)) return false;
      if (!q) return true;
      return (
        faq.question.toLowerCase().includes(q) ||
        faq.answer.toLowerCase().includes(q)
      );
    });
  }, [localizedFaqs, searchQuery, selectedCategory, roleFilter]);

  const validateSupportForm = () => {
    const errors = {};
    if (!supportName.trim() || supportName.trim().length < 2) {
      errors.name = t('help.supportErrName', 'Enter your name (at least 2 characters).');
    }
    if (!supportEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail.trim())) {
      errors.email = t('help.supportErrEmail', 'Enter a valid reply email address.');
    }
    if (!supportSubject.trim() || supportSubject.trim().length < 5) {
      errors.subject = t('help.supportErrSubject', 'Provide a short subject (at least 5 characters).');
    }
    if (!supportMessage.trim() || supportMessage.trim().length < 20) {
      errors.message = t(
        'help.supportErrMessage',
        'Describe your question or issue (at least 20 characters).'
      );
    }
    setSupportErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handlePrepareSupportRequest = async (event) => {
    event.preventDefault();
    setCopiedFeedback('');
    setSupportSubmitResult(null);
    if (!validateSupportForm()) return;

    const topicTitle =
      localizedCategories.find((c) => c.id === supportTopic)?.title || supportTopic;
    const formatted = [
      `WORKSPHERE Support Request Draft`,
      `Name: ${supportName.trim()}`,
      `Reply Email: ${supportEmail.trim()}`,
      `Account Role View: ${roleFilter}`,
      `Category: ${topicTitle}`,
      `Subject: ${supportSubject.trim()}`,
      '',
      supportMessage.trim(),
    ].join('\n');

    setPreparedDraft(formatted);

    if (!userId) {
      setSupportSubmitResult({
        type: 'fallback',
        emailRelayConfigured: false,
        message: t(
          'help.supportSignInToSubmit',
          'Sign in to submit your support request to the database, or copy the structured draft below.'
        ),
      });
      return;
    }

    setSupportSubmitting(true);
    try {
      const res = await submitSupportRequest({
        contactName: supportName.trim(),
        replyEmail: supportEmail.trim(),
        topic: supportTopic,
        subject: supportSubject.trim(),
        message: supportMessage.trim(),
      });
      if (res?.ticket) {
        setMyTickets((prev) => [res.ticket, ...prev]);
        setSupportSubmitResult({
          type: 'success',
          ticket: res.ticket,
          emailRelayConfigured: Boolean(res.emailRelayConfigured),
          message: '',
        });
        setSupportSubject('');
        setSupportMessage('');
      } else {
        setSupportSubmitResult({
          type: 'fallback',
          emailRelayConfigured: Boolean(res?.emailRelayConfigured),
          message: t(
            'help.supportFallbackError',
            'Support ticket could not be persisted; copy the structured summary below.'
          ),
        });
      }
    } catch (err) {
      setSupportSubmitResult({
        type: 'fallback',
        emailRelayConfigured: false,
        message:
          err?.message ||
          t(
            'help.supportFallbackError',
            'Support backend or Migration 021 is not yet reachable; your structured draft is ready to copy below.'
          ),
      });
    } finally {
      setSupportSubmitting(false);
    }
  };

  const handleCopyDraft = async () => {
    if (!preparedDraft || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(preparedDraft);
      setCopiedFeedback(
        t('help.supportCopiedSuccess', 'Support request draft copied to your clipboard.')
      );
    } catch {
      setCopiedFeedback(
        t(
          'help.supportCopiedFallback',
          'Unable to access clipboard automatically; copy the text manually.'
        )
      );
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-0 lg:py-0">
      <PageHeader
        title={t('help.pageTitle', 'Help Center & Interactive Tutorials')}
        description={t(
          'help.pageSubtitle',
          'Step-by-step walkthroughs, role-specific guides, FAQs, and support options for workers and recruiters.'
        )}
        badge={
          <Badge variant="primary">
            {completedTutorialsCount} / {localizedTutorials.length}{' '}
            {t('help.tutorialsCompleted', 'Tutorials Complete')}
          </Badge>
        }
      />

      {/* Search & Role Audience Bar */}
      <Card padding="md" className="space-y-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-8">
            <SearchBar
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery('')}
              placeholder={t(
                'help.searchPlaceholder',
                'Search help topics, tutorials, resumes, hiring offers, or FAQs...'
              )}
              ariaLabel={t('help.searchAriaLabel', 'Search Help Center')}
            />
          </div>
          <div className="md:col-span-4">
            <Select
              name="helpCategoryFilter"
              aria-label={t('help.filterCategoryAriaLabel', 'Filter help category')}
              value={selectedCategory}
              options={[
                { value: 'ALL', label: t('help.allCategoriesOption', 'All 12 Help Categories') },
                ...localizedCategories.map((c) => ({ value: c.id, label: c.title })),
              ]}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedCategory(val);
                if (val === 'ALL') {
                  searchParams.delete('category');
                } else {
                  searchParams.set('category', val);
                }
                setSearchParams(searchParams, { replace: true });
              }}
            />
          </div>
        </div>

        {/* Role Audience Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={t('attrUi.filterRoleAria', 'Filter guidance by role')}
          >
            <span className="me-1 text-xs font-semibold text-slate-500">
              {t('help.audienceLabel', 'Guidance for')}:
            </span>
            {[
              { key: 'ALL', label: t('help.roleAll', 'Everyone') },
              { key: 'JOB_SEEKER', label: t('help.roleWorker', 'Workers') },
              { key: 'RECRUITER', label: t('help.roleRecruiter', 'Recruiters') },
              { key: 'DUAL', label: t('help.roleDual', 'Dual-Role Accounts') },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={roleFilter === item.key}
                onClick={() => setRoleFilter(item.key)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                  roleFilter === item.key
                    ? 'bg-[#0F2942] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500">
            {t('help.tutorialProgressLabel', 'Tutorial progress')}: <strong>{overallTutorialPct}%</strong>
          </div>
        </div>
      </Card>

      {/* Main Navigation Tabs */}
      <div
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
        role="tablist"
        aria-label={t('attrUi.helpSectionsAria', 'Help Center sections')}
      >
        {[
          { key: 'guides', label: t('help.tabGuides', 'Help Guides'), icon: BookOpen },
          {
            key: 'tutorials',
            label: t('help.tabTutorials', 'Interactive Tutorials'),
            icon: Compass,
          },
          { key: 'faqs', label: t('help.tabFaqs', 'FAQs'), icon: HelpCircle },
          { key: 'support', label: t('help.tabSupport', 'Contact Support'), icon: LifeBuoy },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer',
                isActive
                  ? 'bg-[#0F2942] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: HELP GUIDES */}
      {activeTab === 'guides' ? (
        filteredCategories.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={t('help.noGuidesTitle', 'No matching help guides')}
            description={t('help.noGuidesDesc', 'Try clearing your search query or switching back to Everyone.')}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('ALL');
                  setRoleFilter('ALL');
                }}
              >
                {t('buttons.resetFilters', 'Reset Filters')}
              </Button>
            }
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {filteredCategories.map((cat) => (
              <Card key={cat.id} padding="md" className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-semibold text-[#0F2942]">
                      {cat.title}
                    </h2>
                    <div className="flex flex-wrap gap-1">
                      {cat.roles.map((r) => (
                        <Badge key={r} variant="neutral">
                          {r === 'JOB_SEEKER'
                            ? t('help.roleWorker', 'Worker')
                            : r === 'RECRUITER'
                            ? t('help.roleRecruiter', 'Recruiter')
                            : r === 'DUAL'
                            ? t('help.roleDual', 'Dual-Role')
                            : t('help.roleAll', 'All')}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{cat.summary}</p>

                  <div className="mt-4 space-y-3 divide-y divide-slate-100">
                    {cat.articles.map((article) => (
                      <article key={article.id} className="pt-3 first:pt-0">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {article.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          {article.body}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveArticleRef({ categoryId: cat.id, articleId: article.id })
                            }
                            className="text-xs font-semibold text-[#0F2942] hover:underline cursor-pointer"
                          >
                            {t('help.readArticleBtn', 'Read full guide')}
                          </button>
                          {article.actionTo ? (
                            <Link
                              to={article.actionTo}
                              className="text-xs font-semibold text-[#0A66C2] hover:underline"
                            >
                              {article.actionLabel} →
                            </Link>
                          ) : null}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : null}

      {/* SECTION 2: INTERACTIVE TUTORIALS */}
      {activeTab === 'tutorials' ? (
        <div className="space-y-4">
          <Card padding="md" className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#0F2942]">
                {t('help.walkthroughProgressTitle', 'Your Guided Walkthrough Progress')}
              </h2>
              <p className="text-xs text-slate-600">
                {t(
                  'help.walkthroughProgressSubtitle',
                  'Follow step-by-step guides or skip and revisit any tutorial anytime.'
                )}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-36 overflow-hidden rounded-full bg-slate-100 h-2.5">
                <div
                  className="h-full bg-[#0A66C2] transition-all"
                  style={{ width: `${overallTutorialPct}%` }}
                />
              </div>
              <span className="text-xs font-semibold text-[#0F2942]">
                {overallTutorialPct}%
              </span>
            </div>
          </Card>

          {visibleTutorials.length === 0 ? (
            <EmptyState
              icon={Compass}
              title={t('help.noTutorialsTitle', 'No tutorials match your filter')}
              description={t('help.noTutorialsDesc', 'Try switching audience filter to Everyone or clearing your search.')}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {visibleTutorials.map((tut) => {
                const prog = tutorialProgress[tut.id];
                const status = prog?.status || 'NOT_STARTED';
                return (
                  <Card key={tut.id} padding="md" className="flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge
                          variant={
                            status === 'COMPLETED'
                              ? 'success'
                              : status === 'IN_PROGRESS'
                              ? 'primary'
                              : status === 'SKIPPED'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {status === 'COMPLETED'
                            ? t('help.tutorialCompletedBadge', 'Completed')
                            : status === 'IN_PROGRESS'
                            ? `${t('help.tutorialInProgressBadge', 'Step')} ${(prog.stepIndex ?? 0) + 1}/${tut.steps.length}`
                            : status === 'SKIPPED'
                            ? t('help.tutorialSkippedBadge', 'Skipped')
                            : `${tut.steps.length} ${t('help.stepsWord', 'steps')} · ~${tut.estimatedMinutes} ${t('help.minUnit', 'min')}`}
                        </Badge>
                        {tut.difficultyLabel ? (
                          <Badge variant="neutral">{tut.difficultyLabel}</Badge>
                        ) : null}
                        <div className="flex gap-1">
                          {tut.roles.map((r) => (
                            <Badge key={r} variant="neutral">
                              {r === 'JOB_SEEKER'
                                ? t('help.roleWorker', 'Worker')
                                : r === 'RECRUITER'
                                ? t('help.roleRecruiter', 'Recruiter')
                                : r === 'DUAL'
                                ? t('help.roleDual', 'Dual-Role')
                                : t('help.roleAll', 'All')}
                            </Badge>
                          ))}
                        </div>
                      </div>

                      <h3 className="mt-2.5 text-base font-semibold text-[#0F2942]">
                        {tut.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {tut.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                      <Button
                        type="button"
                        variant={status === 'COMPLETED' ? 'outline' : 'primary'}
                        size="sm"
                        leftIcon={status === 'COMPLETED' ? RotateCcw : PlayCircle}
                        onClick={() => setActiveTutorial(tut)}
                      >
                        {status === 'COMPLETED'
                          ? t('help.revisitTutorialBtn', 'Revisit')
                          : status === 'IN_PROGRESS'
                          ? t('help.resumeTutorialBtn', 'Resume')
                          : t('help.startTutorialBtn', 'Start Walkthrough')}
                      </Button>

                      {status !== 'COMPLETED' && status !== 'SKIPPED' ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSkipTutorial(tut.id)}
                        >
                          {t('help.skipTutorialBtn', 'Skip')}
                        </Button>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* SECTION 3: CATEGORIZED FAQs */}
      {activeTab === 'faqs' ? (
        filteredFaqs.length === 0 ? (
          <EmptyState
            icon={HelpCircle}
            title={t('help.noFaqsTitle', 'No FAQs match your search')}
            description={t('help.noFaqsDesc', 'Try different keywords or reset category and role filters.')}
          />
        ) : (
          <Card padding="none">
            <ul className="divide-y divide-slate-200">
              {filteredFaqs.map((faq) => {
                const isOpen = Boolean(openFaqIds[faq.id]);
                const catTitle =
                  localizedCategories.find((c) => c.id === faq.category)?.title || faq.category;
                return (
                  <li key={faq.id} className="p-4 sm:px-6">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpenFaqIds((prev) => ({ ...prev, [faq.id]: !isOpen }))
                      }
                      className="flex w-full items-start justify-between gap-4 text-start cursor-pointer"
                    >
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0A66C2]">
                          {catTitle}
                        </span>
                        <p className="mt-0.5 text-sm font-semibold text-[#0F2942]">
                          {faq.question}
                        </p>
                      </div>
                      <ChevronDown
                        className={cn(
                          'mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform',
                          isOpen ? 'rotate-180' : ''
                        )}
                        aria-hidden="true"
                      />
                    </button>

                    {isOpen ? (
                      <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                        {faq.answer}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        )
      ) : null}

      {/* SECTION 4: HONEST CONTACT & SUPPORT REQUEST BUILDER */}
      {activeTab === 'support' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Card>
              <CardHeader
                title={t('help.supportTitle', 'Contact Support')}
                subtitle={t(
                  'help.supportSubtitle',
                  'Validate and prepare a structured support request.'
                )}
              />

              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0A66C2]" aria-hidden="true" />
                <p>
                  <strong>{t('help.supportNoticeTitle', 'Support Delivery Status:')}</strong>{' '}
                  {userId
                    ? ticketCapability.emailRelayConfigured
                      ? t(
                          'help.supportBackendEmailReady',
                          'Authenticated submissions are saved to your WORKSPHERE support ticket queue and forwarded via server email transport.'
                        )
                      : t(
                          'help.supportNoticeBodyActive',
                          'Authenticated submissions are persisted to your WORKSPHERE support ticket queue (POST /api/support). Outbound email notifications stay inactive until server SMTP/email credentials are configured.'
                        )
                    : t(
                        'help.supportNoticeBodyAnon',
                        'Sign in to submit requests to your persistent ticket queue, or prepare a copyable structured summary offline.'
                      )}
                </p>
              </div>

              {Object.keys(supportErrors).length > 0 ? (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <p>{t('help.supportErrBanner', 'Please fix the highlighted support form fields below.')}</p>
                </div>
              ) : null}

              <form onSubmit={handlePrepareSupportRequest} noValidate className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    name="supportName"
                    label={t('help.supportNameLabel', 'Your name')}
                    value={supportName}
                    error={supportErrors.name}
                    onChange={(e) => setSupportName(e.target.value)}
                    required
                  />
                  <Input
                    name="supportEmail"
                    type="email"
                    label={t('help.supportEmailLabel', 'Reply email')}
                    value={supportEmail}
                    error={supportErrors.email}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    required
                  />
                </div>

                <Select
                  name="supportTopic"
                  label={t('help.supportTopicLabel', 'Help topic')}
                  value={supportTopic}
                  options={localizedCategories.map((c) => ({
                    value: c.id,
                    label: c.title,
                  }))}
                  onChange={(e) => setSupportTopic(e.target.value)}
                />

                <Input
                  name="supportSubject"
                  label={t('help.supportSubjectLabel', 'Subject')}
                  placeholder={t(
                    'help.supportSubjectPlaceholder',
                    'Short summary of your issue or question'
                  )}
                  value={supportSubject}
                  error={supportErrors.subject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  required
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="support-message"
                    className="block text-start text-sm font-medium text-slate-700"
                  >
                    {t('help.supportMessageLabel', 'Message details')}{' '}
                    <span className="text-red-600" aria-hidden="true">*</span>
                  </label>
                  <textarea
                    id="support-message"
                    rows={5}
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder={t(
                      'help.supportMessagePlaceholder',
                      'Describe the page, steps taken, and any error message displayed...'
                    )}
                    aria-invalid={supportErrors.message ? 'true' : undefined}
                    className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
                  />
                  {supportErrors.message ? (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {supportErrors.message}
                    </p>
                  ) : null}
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={supportSubmitting}
                  >
                    {userId
                      ? t('help.supportSubmitBtn', 'Submit Support Request')
                      : t('help.supportPrepareBtn', 'Prepare Support Request')}
                  </Button>
                </div>
              </form>
            </Card>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <Card>
              <CardHeader
                title={t('help.supportSummaryTitle', 'Support Submission & Summary')}
                subtitle={t(
                  'help.supportSummarySub',
                  'Track saved request status or copy your structured draft as a fallback.'
                )}
              />

              {supportSubmitResult?.type === 'success' && supportSubmitResult.ticket ? (
                <div className="mt-4 space-y-3">
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {t('help.supportSubmittedTitle', 'Support request saved.')}{' '}
                        <code>#{String(supportSubmitResult.ticket.id).slice(0, 8)}</code>
                      </p>
                      <p>
                        {supportSubmitResult.emailRelayConfigured
                          ? t(
                              'help.supportEmailSentNotice',
                              'Saved to database and queued via configured email relay.'
                            )
                          : t(
                              'help.supportNoEmailRelayNotice',
                              'Saved to database (public.support_requests). External email relay is not configured.'
                            )}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {supportSubmitResult?.type === 'fallback' && supportSubmitResult.message ? (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <p>{supportSubmitResult.message}</p>
                </div>
              ) : null}

              {preparedDraft ? (
                <div className="mt-4 space-y-3">
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    {preparedDraft}
                  </pre>

                  {copiedFeedback ? (
                    <p className="text-xs font-medium text-emerald-700">{copiedFeedback}</p>
                  ) : null}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={ClipboardCopy}
                    onClick={handleCopyDraft}
                    className="w-full"
                  >
                    {t('help.supportCopyBtn', 'Copy Support Summary')}
                  </Button>
                </div>
              ) : !supportSubmitResult ? (
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  {t(
                    'help.supportEmptyRight',
                    'Complete and submit the form to log your request or generate a structured fallback draft.'
                  )}
                </p>
              ) : null}
            </Card>

            {userId ? (
              <Card>
                <CardHeader
                  title={t('help.myTicketsTitle', 'My Support Requests')}
                  subtitle={t('help.myTicketsSub', 'Requests submitted from your account.')}
                />
                <div className="mt-3">
                  {ticketsLoading ? (
                    <p className="text-xs text-slate-500">
                      {t('help.loadingTickets', 'Loading your support tickets...')}
                    </p>
                  ) : myTickets.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {t('help.noTicketsYet', 'No support requests submitted yet.')}
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {myTickets.slice(0, 6).map((ticket) => (
                        <li key={ticket.id} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {ticket.subject}
                            </p>
                            <Badge
                              variant={
                                ticket.status === 'RESOLVED' || ticket.status === 'CLOSED'
                                  ? 'success'
                                  : 'neutral'
                              }
                            >
                              {formatEnumLabel(ticket.status, t)}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {ticket.topic} · {formatDate(ticket.created_at, language)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Article Reader Modal */}
      {activeArticleContext ? (
        <Modal
          isOpen
          onClose={() => setActiveArticleRef(null)}
          title={activeArticleContext.article.title}
          description={activeArticleContext.category.title}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-slate-700">
              {activeArticleContext.article.body}
            </p>

            {activeArticleContext.article.actionTo ? (
              <div>
                <Link
                  to={activeArticleContext.article.actionTo}
                  onClick={() => setActiveArticleRef(null)}
                >
                  <Button variant="primary" size="sm">
                    {activeArticleContext.article.actionLabel}
                  </Button>
                </Link>
              </div>
            ) : null}

            {activeArticleContext.related.length > 0 ? (
              <div className="border-t border-slate-200 pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {t('help.relatedArticlesHeading', 'Related in this topic')}
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {activeArticleContext.related.map((rel) => (
                    <li key={rel.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveArticleRef({
                            categoryId: activeArticleContext.category.id,
                            articleId: rel.id,
                          })
                        }
                        className="text-start text-xs font-semibold text-[#0A66C2] hover:underline cursor-pointer"
                      >
                        {rel.title} →
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {/* Interactive Tutorial Walkthrough Modal */}
      {activeTutorial ? (
        <TutorialModal
          key={activeTutorial.id}
          tutorial={activeTutorial}
          initialStepIndex={tutorialProgress[activeTutorial.id]?.stepIndex || 0}
          onClose={() => setActiveTutorial(null)}
          onStepChange={handleTutorialStep}
          onSkip={handleSkipTutorial}
          onComplete={handleCompleteTutorial}
        />
      ) : null}
    </div>
  );
}
