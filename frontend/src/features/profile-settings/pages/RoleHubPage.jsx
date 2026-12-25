import { useState } from 'react';
import { ArrowRight, Briefcase, UserCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../shared/components/common/Button';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useWorkspaceRole } from '../../../shared/hooks/useWorkspaceRole';
import { isPrototypeId, selectPrototypeWorkspace } from '../services/prototypeStore';
import { enableWorkspaceRole } from '../services/workspaceService';

/**
 * Post-onboarding Workspace Selection page (/workspace and legacy /hub):
 * Replaces the generic Role Hub with two clear workspace choices:
 * Job Seeker and Recruiter. Clicking a workspace opens that dashboard directly.
 */
export function RoleHubPage() {
  const navigate = useNavigate();
  const { user, profile, refreshAccountData } = useAuth();
  const { t } = useLanguage();
  const { setActiveRole } = useWorkspaceRole();
  const [selecting, setSelecting] = useState(null);
  const [error, setError] = useState('');

  const handleSelectWorkspace = async (workspaceRole) => {
    if (!user?.id || selecting) return;
    setSelecting(workspaceRole);
    setError('');
    try {
      if (isPrototypeId(user.id)) selectPrototypeWorkspace(user.id, workspaceRole);
      else await enableWorkspaceRole(user.id, workspaceRole);
      await refreshAccountData();
      setActiveRole(workspaceRole === 'RECRUITER' ? 'RECRUITER' : 'WORKER');
      navigate(workspaceRole === 'RECRUITER' ? '/recruiter/dashboard' : '/dashboard', {
        replace: true,
      });
    } catch (err) {
      setError(
        err?.message ||
          t('hub.openWorkspaceError', 'Unable to open workspace. Please try again.')
      );
    } finally {
      setSelecting(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="mx-auto max-w-xl text-center">
        <h1 className="ws-heading-display text-2xl font-bold text-[var(--ws-text)] sm:text-3xl">
          {t('hub.chooseWorkspaceTitle', 'Choose Your Workspace')}
        </h1>
        <p className="mt-2 text-sm text-[var(--ws-text-muted)]">
          {profile?.full_name
            ? t(
                'hub.chooseWorkspaceSubtitleNamed',
                'Welcome, {name}. Select how you would like to start in WORKSPHERE.',
                { name: profile.full_name }
              )
            : t(
                'hub.chooseWorkspaceSubtitle',
                'Select how you would like to start in WORKSPHERE.'
              )}
        </p>
      </div>

      {error ? <p role="alert" className="text-sm text-[var(--ws-danger-text)]">{error}</p> : null}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Job Seeker Workspace */}
        <section
          aria-labelledby="ws-choice-seeker"
          className="flex flex-col justify-between rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-6 transition-colors hover:border-[var(--ws-border-strong)] sm:p-7"
        >
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] text-[var(--ws-accent-text)]">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2
              id="ws-choice-seeker"
              className="mt-4 text-xl font-semibold text-[var(--ws-text)]"
            >
              {t('hub.seekerCardTitle', 'Job Seeker')}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ws-text-muted)]">
              {t(
                'hub.seekerCardDesc',
                'Discover opportunities, find work that matches your skills and apply.'
              )}
            </p>
          </div>

          <div className="mt-6 pt-2">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              rightIcon={ArrowRight}
              isLoading={selecting === 'JOB_SEEKER'}
              disabled={Boolean(selecting)}
              onClick={() => handleSelectWorkspace('JOB_SEEKER')}
            >
              {t('hub.openSeekerDashboard', 'Open Job Seeker Dashboard')}
            </Button>
          </div>
        </section>

        {/* Recruiter Workspace */}
        <section
          aria-labelledby="ws-choice-recruiter"
          className="flex flex-col justify-between rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-6 transition-colors hover:border-[var(--ws-border-strong)] sm:p-7"
        >
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] text-[var(--ws-accent-text)]">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2
              id="ws-choice-recruiter"
              className="mt-4 text-xl font-semibold text-[var(--ws-text)]"
            >
              {t('hub.recruiterCardTitle', 'Recruiter')}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ws-text-muted)]">
              {t(
                'hub.recruiterCardDesc',
                'Publish opportunities, discover candidates and manage hiring.'
              )}
            </p>
          </div>

          <div className="mt-6 pt-2">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              rightIcon={ArrowRight}
              isLoading={selecting === 'RECRUITER'}
              disabled={Boolean(selecting)}
              onClick={() => handleSelectWorkspace('RECRUITER')}
            >
              {t('hub.openRecruiterDashboard', 'Open Recruiter Dashboard')}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
