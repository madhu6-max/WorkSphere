import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Flag,
  Info,
  Save,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AccordionSection } from '../../../shared/components/common/AccordionSection';
import { Badge } from '../../../shared/components/common/Badge';
import { AccessibilityControls } from '../../../shared/components/accessibility/AccessibilityControls';
import { Button } from '../../../shared/components/common/Button';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LanguageSelector } from '../../../shared/components/common/LanguageSelector';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { Select } from '../../../shared/components/common/Select';
import { ThemeToggle } from '../../../shared/components/common/ThemeToggle';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { checkBackendHealth } from '../../../config/api';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_FREQUENCY_OPTIONS,
  fetchNotificationDeliveryCapabilities,
  fetchNotificationPreferences,
  saveNotificationPreferences,
} from '../../notifications/services/notificationService';
import {
  fetchBlockedUsers,
  fetchMyEmploymentDisputes,
  fetchMyModerationContext,
  fetchMySubmittedReports,
  unblockUser,
  withdrawEmploymentDispute,
} from '../../verification/services/trustSafetyService';
import { RequestReviewPanel } from '../../verification/components/RequestReviewPanel';
import {
  resetPrototypeDemoData,
} from '../services/prototypeStore';
import { enableDevicePush, disableDevicePush, hasDevicePushSubscription } from '../../notifications/services/pushDeviceService';
import { enableWorkspaceRole } from '../services/workspaceService';
import { formatDate, formatEnumLabel } from '../../../shared/utils/formatters';

const PREFERENCE_TOGGLES = [
  {
    key: 'matching_jobs_enabled',
    labelKey: 'settings.prefMatchingJobsLabel',
    fallbackLabel: 'Matching job alerts',
    descKey: 'settings.prefMatchingJobsDesc',
    fallbackDesc: 'Notify when newly published jobs match your skills, interests, location, and preferences.',
  },
  {
    key: 'urgent_jobs_enabled',
    labelKey: 'settings.prefUrgentJobsLabel',
    fallbackLabel: 'Urgent job alerts',
    descKey: 'settings.prefUrgentJobsDesc',
    fallbackDesc: 'Notify when urgent hiring opportunities match your profile.',
  },
  {
    key: 'application_updates_enabled',
    labelKey: 'settings.prefAppUpdatesLabel',
    fallbackLabel: 'Application updates',
    descKey: 'settings.prefAppUpdatesDesc',
    fallbackDesc: 'Receive updates when applications are submitted, shortlisted, updated, or withdrawn.',
  },
  {
    key: 'interview_updates_enabled',
    labelKey: 'settings.prefInterviewUpdatesLabel',
    fallbackLabel: 'Interview scheduling & updates',
    descKey: 'settings.prefInterviewUpdatesDesc',
    fallbackDesc: 'Receive alerts when interviews are scheduled, rescheduled, completed, or cancelled.',
  },
  {
    key: 'hiring_updates_enabled',
    labelKey: 'settings.prefHiringUpdatesLabel',
    fallbackLabel: 'Hiring offers & employment updates',
    descKey: 'settings.prefHiringUpdatesDesc',
    fallbackDesc: 'Receive alerts for hiring offers, confirmations, start updates, and completion.',
  },
  {
    key: 'message_alerts_enabled',
    labelKey: 'settings.prefMessagesLabel',
    fallbackLabel: 'Message alerts',
    descKey: 'settings.prefMessagesDesc',
    fallbackDesc: 'Receive alerts for incoming messages without exposing private text in previews.',
  },
  {
    key: 'trust_safety_enabled',
    labelKey: 'settings.prefTrustSafetyLabel',
    fallbackLabel: 'Trust, safety & account alerts',
    descKey: 'settings.prefTrustSafetyDesc',
    fallbackDesc: 'Receive verification decisions, moderation, appeal, dispute, and account safety alerts.',
  },
  {
    key: 'email_opt_in',
    labelKey: 'settings.prefEmailLabel',
    fallbackLabel: 'Email notifications',
    descKey: 'settings.prefEmailDesc',
    fallbackDesc: 'Allow eligible notifications to be queued for email delivery when server email transport is configured.',
  },
  {
    key: 'push_enabled',
    labelKey: 'settings.prefPushLabel',
    fallbackLabel: 'Push / in-app alerts',
    descKey: 'settings.prefPushDesc',
    fallbackDesc: 'Enable real-time in-app notification delivery and push consent when server VAPID push is configured.',
  },
];

/**
 * Account Settings (/settings) featuring live Notification Preferences
 * connected to public.notification_preferences plus backend health status.
 */
export function SettingsPage() {
  const { user, profile, hasWorkerRole, hasRecruiterRole, isAdmin, refreshAccountData } = useAuth();
  const { language, direction, locale, t } = useLanguage();
  const userId = user?.id;
  const [roleError, setRoleError] = useState('');
  const [enablingRole, setEnablingRole] = useState(null);
  const handleEnableRole = async (role) => {
    setRoleError('');
    setEnablingRole(role);
    try {
      await enableWorkspaceRole(userId, role);
      await refreshAccountData();
    } catch (err) {
      setRoleError(err?.message || 'Unable to enable role.');
    } finally {
      setEnablingRole(null);
    }
  };

  const [prefs, setPrefs] = useState(DEFAULT_NOTIFICATION_PREFERENCES);
  const [isLoadingPrefs, setIsLoadingPrefs] = useState(true);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState('');
  const [prefsSavedMessage, setPrefsSavedMessage] = useState('');
  const [langSavedMessage, setLangSavedMessage] = useState('');
  const [deliveryCaps, setDeliveryCaps] = useState(null);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    let active = true;
    hasDevicePushSubscription().then((value) => { if (active) setDeviceSubscribed(value); }).catch(() => {});
    return () => { active = false; };
  }, [userId]);
  const handleDevicePush = async (enable) => {
    setPushBusy(true);
    setPrefsError('');
    setPrefsSavedMessage('');
    try {
      if (enable) await enableDevicePush(deliveryCaps?.push?.publicKey);
      else await disableDevicePush();
      setPrefsSavedMessage(enable ? 'This device is registered for push. Delivery has not been verified.' : 'Push disabled on this device.');
    } catch (err) {
      setPrefsError(err?.message || 'Unable to change device push settings.');
    } finally {
      setDeviceSubscribed(await hasDevicePushSubscription().catch(() => false));
      setPushBusy(false);
    }
  };

  const [health, setHealth] = useState({ status: 'Checking...', message: '' });

  const [blockedUsers, setBlockedUsers] = useState([]);
  const [submittedReports, setSubmittedReports] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [withdrawingDisputeId, setWithdrawingDisputeId] = useState('');
  const [confirmWithdrawId, setConfirmWithdrawId] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');
  const [disputeError, setDisputeError] = useState('');
  const [disputeSuccess, setDisputeSuccess] = useState('');
  const [moderationContext, setModerationContext] = useState({
    accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
    moderatedJobsById: {},
    appeals: [],
  });
  const [safetyError, setSafetyError] = useState('');
  const [safetySuccess, setSafetySuccess] = useState('');
  const [unblockingId, setUnblockingId] = useState(null);
  const [confirmDemoReset, setConfirmDemoReset] = useState(false);
  const [demoResetDone, setDemoResetDone] = useState(false);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchNotificationPreferences(userId),
      fetchBlockedUsers(userId).catch(() => []),
      fetchMySubmittedReports(userId).catch(() => []),
      fetchMyEmploymentDisputes(userId).catch(() => []),
      fetchMyModerationContext(userId).catch(() => ({
        accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
        moderatedJobsById: {},
        appeals: [],
      })),
      fetchNotificationDeliveryCapabilities(),
    ])
      .then(([data, blocks, reports, disputeList, modCtx, caps]) => {
        if (!active) return;
        setPrefs(data);
        setBlockedUsers(blocks);
        setSubmittedReports(reports);
        setDisputes(disputeList);
        setModerationContext(modCtx);
        setDeliveryCaps(caps);
        setPrefsError('');
      })
      .catch((err) => {
        if (!active) return;
        setPrefsError(err?.message || 'Unable to load notification preferences.');
      })
      .finally(() => {
        if (active) setIsLoadingPrefs(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const handleUnblockUser = async (blockedUserId) => {
    if (!blockedUserId || unblockingId) return;
    setUnblockingId(blockedUserId);
    setSafetyError('');
    setSafetySuccess('');
    try {
      await unblockUser(blockedUserId);
      setBlockedUsers((prev) =>
        prev.filter((entry) => entry.blocked_user_id !== blockedUserId)
      );
      setSafetySuccess('User unblocked. You can message this account again where eligible.');
    } catch (err) {
      setSafetyError(err?.message || 'Unable to unblock user.');
    } finally {
      setUnblockingId(null);
    }
  };

  const handleWithdrawDispute = async (disputeId) => {
    setDisputeError('');
    setDisputeSuccess('');
    setWithdrawingDisputeId(disputeId);
    try {
      await withdrawEmploymentDispute({
        disputeId,
        reason: withdrawReason,
      });
      setConfirmWithdrawId('');
      setWithdrawReason('');
      const refreshedDisputes = await fetchMyEmploymentDisputes(userId).catch(() => []);
      setDisputes(refreshedDisputes);
      setDisputeSuccess('Employment dispute withdrawn.');
    } catch (err) {
      setDisputeError(err?.message || 'Unable to withdraw this dispute.');
    } finally {
      setWithdrawingDisputeId('');
    }
  };

  const accountAppeals = (moderationContext.appeals || []).filter((a) => !a.job_id);
  const showAccountReviewSection =
    Boolean(moderationContext.accountIssue?.hasRestriction) || accountAppeals.length > 0;

  useEffect(() => {
    const controller = new AbortController();

    checkBackendHealth(controller.signal)
      .then((data) => {
        setHealth({
          status: 'Connected',
          message: data?.message || 'Backend API reachable.',
        });
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setHealth({
          status: 'Disconnected',
          message: 'Backend server is not currently reachable.',
        });
      });

    return () => controller.abort();
  }, []);

  const handleTogglePref = (key) => {
    setPrefsSavedMessage('');
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSavePrefs = async (event) => {
    event.preventDefault();
    setPrefsError('');
    setPrefsSavedMessage('');
    setIsSavingPrefs(true);
    try {
      const saved = await saveNotificationPreferences(prefs);
      setPrefs(saved);
      setPrefsSavedMessage('Notification preferences saved.');
    } catch (err) {
      setPrefsError(err?.message || 'Unable to save notification preferences.');
    } finally {
      setIsSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('settings.pageTitle', 'Settings')}
        description={t(
          'settings.pageSubtitle',
          'Manage language, appearance, notifications, workspace access, and safety controls.'
        )}
      />

      {/* Accordion 1: Language & Region (open by default) */}
      <AccordionSection
        id="settings-language"
        title={t('settings.languageCardTitle', 'Interface Language & Region')}
        subtitle={`${locale} · ${direction.toUpperCase()}`}
        defaultOpen
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="block text-start text-xs font-medium text-[var(--ws-text-secondary)]">
              {t('settings.languageLabel', 'Preferred Interface Language')}
            </label>
            <LanguageSelector
              className="w-full"
              onSaved={() => {
                setLangSavedMessage(
                  t('settings.languageSaved', 'Language preference saved.')
                );
              }}
            />
            {langSavedMessage ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-2.5 text-xs text-[var(--ws-success-text)]">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <p>{langSavedMessage}</p>
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-xs">
              <div>
                <dt className="text-[var(--ws-text-muted)]">{t('settingsUi.language', 'Language')}</dt>
                <dd className="font-semibold text-[var(--ws-text)]">{language}</dd>
              </div>
              <div>
                <dt className="text-[var(--ws-text-muted)]">{t('settingsUi.direction', 'Direction')}</dt>
                <dd className="font-semibold uppercase text-[var(--ws-text)]">{direction}</dd>
              </div>
              <div>
                <dt className="text-[var(--ws-text-muted)]">{t('settingsUi.locale', 'Locale')}</dt>
                <dd className="font-semibold text-[var(--ws-text)]">{locale}</dd>
              </div>
              <div>
                <dt className="text-[var(--ws-text-muted)]">{t('settingsUi.country', 'Country')}</dt>
                <dd className="font-semibold text-[var(--ws-text)]">
                  {profile?.country_code || 'Not set'}
                </dd>
              </div>
            </dl>
            <Link to="/profile">
              <Button variant="outline" size="sm">
                Update Profile Location
              </Button>
            </Link>
          </div>
        </div>
      </AccordionSection>

      {/* Accordion 2: Appearance & Accessibility */}
      <AccordionSection
        id="settings-accessibility"
        title={t('settings.accessibilityCardTitle', 'Appearance & Accessibility')}
        subtitle={t(
          'accessibility.settingsSubtitle',
          'Theme mode, text size, contrast, and reduced motion.'
        )}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
            <div>
              <p className="text-xs font-semibold text-[var(--ws-text)]">{t('settingsUi.colorTheme', 'Color Theme')}</p>
              <p className="text-xs text-[var(--ws-text-muted)]">
                Switch between Light, Dark, or System preference.
              </p>
            </div>
            <ThemeToggle />
          </div>
          <AccessibilityControls />
        </div>
      </AccordionSection>

      {/* Accordion 3: Notification Preferences */}
      <AccordionSection
        id="settings-notifications"
        title={t('settings.notifCardTitle', 'Notification Preferences')}
        subtitle={t('settingsUi.notifSubtitle', 'Configure alerts and delivery frequency.')}
        badge={<Bell className="h-3.5 w-3.5 text-[var(--ws-accent-text)]" aria-hidden="true" />}
      >
        {prefsError ? (
          <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3 text-xs text-[var(--ws-danger-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{prefsError}</p>
          </div>
        ) : null}

        {prefsSavedMessage ? (
          <div role="status" className="mb-3 flex items-start gap-2 rounded-lg border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-3 text-xs text-[var(--ws-success-text)]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{prefsSavedMessage}</p>
          </div>
        ) : null}

        {isLoadingPrefs ? (
          <LoadingState label={t('settingsUi.loadingNotifPrefs', 'Loading notification preferences...')} />
        ) : (
          <form onSubmit={handleSavePrefs} className="space-y-4">
            <div className="divide-y divide-[var(--ws-border-subtle)] rounded-lg border border-[var(--ws-border)]">
              {PREFERENCE_TOGGLES.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start justify-between gap-4 px-3.5 py-2.5 hover:bg-[var(--ws-surface-subtle)]"
                >
                  <div>
                    <p className="text-sm font-medium text-[var(--ws-text)]">
                      {t(item.labelKey, item.fallbackLabel)}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
                      {item.key === 'email_opt_in' ? 'Opt in to instant email alerts. You can switch this off at any time. Private notification contents are not sent by email.' : t(item.descKey, item.fallbackDesc)}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[item.key])}
                    onChange={() => handleTogglePref(item.key)}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-[var(--ws-border-strong)]"
                  />
                </label>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
              <Select
                name="frequency"
                label={t('settings.prefFrequencyLabel', 'Delivery frequency')}
                value={prefs.frequency || 'INSTANT'}
                options={NOTIFICATION_FREQUENCY_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: formatEnumLabel(opt.value, t),
                }))}
                onChange={(e) => {
                  setPrefsSavedMessage('');
                  setPrefs((prev) => ({ ...prev, frequency: e.target.value }));
                }}
              />
              <div className="flex flex-wrap gap-1.5 pb-1">
                <Badge variant="success">{t('settingsUi.inAppAvailable', 'In-App: Available')}</Badge>
                <Badge variant={deliveryCaps?.email?.configured ? 'success' : 'neutral'}>
                  Email: {deliveryCaps?.email?.configured ? 'Configured; delivery unverified' : 'Inactive'}
                </Badge>
                <Badge variant={deliveryCaps?.push?.configured ? 'success' : 'neutral'}>
                  Push: {deliveryCaps?.push?.configured ? 'Configured; delivery unverified' : 'Inactive'}
                </Badge>
              </div>
            </div>

            {deliveryCaps?.push?.configured || deviceSubscribed ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ws-border)] p-3 text-sm">
                <p className="text-xs text-[var(--ws-text-muted)]">
                  Save instant push preferences, then explicitly register this browser to receive generic alerts.
                  {deviceSubscribed ? ' This browser has a local push subscription.' : ''}
                </p>
                <Button type="button" variant="outline" size="sm" disabled={pushBusy || isSavingPrefs || (!deviceSubscribed && (!prefs.push_enabled || prefs.frequency !== 'INSTANT'))}
                  onClick={() => handleDevicePush(!deviceSubscribed)}>
                  {pushBusy ? 'Working...' : deviceSubscribed ? 'Disable push on this device' : 'Enable push on this device'}
                </Button>
              </div>
            ) : null}

            {prefs.frequency === 'DAILY' || prefs.frequency === 'WEEKLY' ? (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  {t(
                    'settings.digestUnimplementedNotice',
                    'Daily and Weekly digest batching is not implemented. In-app alerts continue; no external alerts are sent for these frequencies.'
                  )}
                </p>
              </div>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                leftIcon={Save}
                disabled={isSavingPrefs}
              >
                {isSavingPrefs ? t('buttons.saving', 'Saving...') : t('buttons.saveChanges', 'Save Preferences')}
              </Button>
            </div>
          </form>
        )}
      </AccordionSection>

      {/* Accordion 4: Workspaces & Local Demo Data */}
      <AccordionSection
        id="settings-workspaces"
        title={t('settingsUi.workspacesTitle', 'Workspaces & Local State')}
        subtitle={t('settingsUi.workspacesSubtitle', 'Manage Job Seeker / Recruiter roles or reset local prototype data.')}
      >
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-text-muted)]">
              Active Roles
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {hasWorkerRole ? <Badge variant="primary">JOB_SEEKER</Badge> : null}
              {hasRecruiterRole ? <Badge variant="navy">RECRUITER</Badge> : null}
              {isAdmin ? <Badge variant="success">ADMIN</Badge> : null}
            </div>
            {roleError ? <p role="alert" className="text-sm text-[var(--ws-danger-text)]">{roleError}</p> : null}
            <div className="flex flex-wrap gap-2 pt-1">
              {!hasWorkerRole ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(enablingRole)}
                  isLoading={enablingRole === 'JOB_SEEKER'}
                  onClick={() => handleEnableRole('JOB_SEEKER')}
                >
                  Enable Job Seeker Role
                </Button>
              ) : null}
              {!hasRecruiterRole ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(enablingRole)}
                  isLoading={enablingRole === 'RECRUITER'}
                  onClick={() => handleEnableRole('RECRUITER')}
                >
                  Enable Recruiter Role
                </Button>
              ) : null}
              <Link to="/onboarding">
                <Button type="button" variant="ghost" size="sm">
                  Edit Onboarding
                </Button>
              </Link>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-text-muted)]">
              Prototype Storage
            </p>
            {demoResetDone ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-2.5 text-xs text-[var(--ws-success-text)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t('settingsUi.localResetDone', 'Local prototype data was reset.')}</span>
              </div>
            ) : null}
            {!confirmDemoReset ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDemoResetDone(false);
                  setConfirmDemoReset(true);
                }}
              >
                Reset Local Prototype Data
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-2.5 text-xs text-[var(--ws-warning-text)]">
                <span className="font-medium">{t('settingsUi.confirmLocalReset', 'Confirm local reset?')}</span>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={async () => {
                    resetPrototypeDemoData(userId, true);
                    setConfirmDemoReset(false);
                    setDemoResetDone(true);
                    await refreshAccountData().catch(() => {});
                  }}
                >
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDemoReset(false)}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
        </div>
      </AccordionSection>

      {/* Accordion 5: Safety, Blocked Users & Submitted Reports */}
      <AccordionSection
        id="settings-safety"
        title={t('settingsUi.blockedAndReportsTitle', 'Blocked Users & Submitted Reports')}
        subtitle={t('settingsUi.blockedAndReportsSubtitle', 'Manage blocked accounts and track safety reports.')}
        badge={
          <Badge variant="neutral">
            {blockedUsers.length + submittedReports.length}
          </Badge>
        }
      >
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-text-muted)]">
                {t('settings.blockedUsersTitle', 'Blocked Users')}
              </h3>
              <ShieldAlert className="h-4 w-4 text-[var(--ws-danger-text)]" aria-hidden="true" />
            </div>

            {safetyError ? (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-2.5 text-xs text-[var(--ws-danger-text)]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <p>{safetyError}</p>
              </div>
            ) : null}

            {safetySuccess ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-2.5 text-xs text-[var(--ws-success-text)]">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <p>{safetySuccess}</p>
              </div>
            ) : null}

            {blockedUsers.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title={t('settingsUi.noBlockedTitle', 'No blocked users')}
                description={t('settingsUi.noBlockedDesc', 'Blocked accounts appear here.')}
              />
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)] rounded-lg border border-[var(--ws-border)]">
                {blockedUsers.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ws-text)]">
                        Account #{entry.blocked_user_id.slice(0, 8).toUpperCase()}
                      </p>
                      <p className="text-[11px] text-[var(--ws-text-muted)]">
                        {formatDate(entry.created_at, language)}
                        {entry.reason ? ` · ${entry.reason}` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={unblockingId === entry.blocked_user_id}
                      onClick={() => handleUnblockUser(entry.blocked_user_id)}
                    >
                      {unblockingId === entry.blocked_user_id ? 'Unblocking...' : 'Unblock'}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-text-muted)]">
                {t('settings.submittedReportsTitle', 'Submitted Reports')}
              </h3>
              <Flag className="h-4 w-4 text-[var(--ws-warning-text)]" aria-hidden="true" />
            </div>

            {submittedReports.length === 0 ? (
              <EmptyState
                icon={Flag}
                title={t('settingsUi.noReportsTitle', 'No reports submitted')}
                description={t('settingsUi.noReportsDesc', 'Safety reports you submit appear here.')}
              />
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)] rounded-lg border border-[var(--ws-border)]">
                {submittedReports.map((report) => (
                  <li key={report.id} className="space-y-1 px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      {report.job_id ? (
                        <Link
                          to={`/jobs/${report.job_id}`}
                          className="font-semibold text-[var(--ws-accent-text)] hover:underline"
                        >
                          {report.jobs?.title || `Job #${report.job_id.slice(0, 8).toUpperCase()}`}
                        </Link>
                      ) : (
                        <span className="font-semibold text-[var(--ws-text)]">{t('settingsUi.listingRemoved', 'Listing removed')}</span>
                      )}
                      <Badge
                        variant={
                          report.report_status === 'RESOLVED'
                            ? 'success'
                            : report.report_status === 'DISMISSED'
                              ? 'neutral'
                              : 'warning'
                        }
                      >
                        {formatEnumLabel(report.report_status, t)}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-[var(--ws-text-muted)]">
                      {formatEnumLabel(report.reason, t)} · {formatDate(report.created_at, language)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </AccordionSection>

      {/* Contextual Account Review Section (rendered ONLY if account has a moderation restriction or decision) */}
      {showAccountReviewSection ? (
        <div id="moderation-review">
          <AccordionSection
            id="settings-account-review"
            title={t('settingsUi.accountDecisionTitle', 'Account Decision & Review')}
            subtitle={t('verif.requestReviewDesc', 'We will ask an administrator to check this decision again.')}
            badge={<Badge variant="warning">{t('settingsUi.attention', 'Attention')}</Badge>}
            defaultOpen
          >
            <RequestReviewPanel
              jobId={null}
              decisionSummary={moderationContext.accountIssue?.reason || ''}
              appeals={moderationContext.appeals || []}
              onSubmitted={async () => {
                const modCtx = await fetchMyModerationContext(userId).catch(() => null);
                if (modCtx) setModerationContext(modCtx);
              }}
            />
          </AccordionSection>
        </div>
      ) : null}

      {/* Accordion 5b: Employment Disputes */}
      <div id="settings-disputes">
        <AccordionSection
          id="settings-disputes-section"
          title={t('settingsUi.disputesTitle', 'Employment Disputes')}
          subtitle={t('settingsUi.disputesSubtitle', 'Track or withdraw disputes opened from your active employment records.')}
          badge={<Badge variant="neutral">{disputes.length}</Badge>}
        >
          <div className="space-y-3">
            {disputeError ? (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-2.5 text-xs text-[var(--ws-danger-text)]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <p>{disputeError}</p>
              </div>
            ) : null}
            {disputeSuccess ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-2.5 text-xs text-[var(--ws-success-text)]">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <p>{disputeSuccess}</p>
              </div>
            ) : null}

            {disputes.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title={t('settingsUi.noDisputesTitle', 'No employment disputes')}
                description={t('settingsUi.noDisputesDesc', 'Disputes opened from your employment records appear here.')}
              />
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)] rounded-lg border border-[var(--ws-border)]">
                {disputes.map((disp) => {
                  const canWithdraw = ['OPEN', 'UNDER_REVIEW', 'WAITING_FOR_RESPONSE'].includes(disp.status);
                  return (
                    <li key={disp.id} className="space-y-2 px-3.5 py-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[var(--ws-text)]">{disp.title}</p>
                        <Badge variant={disp.status === 'RESOLVED' ? 'success' : disp.status === 'WITHDRAWN' ? 'neutral' : 'warning'}>
                          {formatEnumLabel(disp.status, t)}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[var(--ws-text-muted)]">
                        {formatEnumLabel(disp.category, t)} · {formatDate(disp.created_at, language)}
                      </p>
                      {disp.resolution ? (
                        <p className="rounded bg-[var(--ws-surface-subtle)] p-2 text-[11px] text-[var(--ws-text)]">
                          <strong>{t('residualUi.resolutionPrefix', 'Resolution:')}</strong> {disp.resolution}
                        </p>
                      ) : null}
                      {canWithdraw ? (
                        <div>
                          {confirmWithdrawId === disp.id ? (
                            <div className="space-y-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-2.5">
                              <input
                                type="text"
                                value={withdrawReason}
                                onChange={(e) => setWithdrawReason(e.target.value)}
                                placeholder={t('settingsUi.withdrawReasonPlaceholder', 'Optional reason for withdrawing')}
                                className="w-full rounded border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 py-1.5 text-xs text-[var(--ws-text)]"
                              />
                              <div className="flex gap-2">
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  disabled={withdrawingDisputeId === disp.id}
                                  onClick={() => handleWithdrawDispute(disp.id)}
                                >
                                  {withdrawingDisputeId === disp.id ? 'Withdrawing...' : 'Confirm'}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setConfirmWithdrawId('');
                                    setWithdrawReason('');
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setConfirmWithdrawId(disp.id);
                                setWithdrawReason('');
                              }}
                            >
                              Withdraw Dispute
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </AccordionSection>
      </div>

      {/* Accordion 6: API Connection Status */}
      <AccordionSection
        id="settings-system"
        title={t('settingsUi.backendStatusTitle', 'Backend Service Status')}
        subtitle={health.message || 'Check server connectivity.'}
        badge={
          <Badge variant={health.status === 'Connected' ? 'success' : 'warning'}>
            {health.status}
          </Badge>
        }
      >
        <div className="flex items-start gap-2.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-xs text-[var(--ws-text-secondary)]">
          <Server className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
          <p>{health.message}</p>
        </div>
      </AccordionSection>
    </div>
  );
}
