import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  SkipForward,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Modal } from '../../../shared/components/common/Modal';

/**
 * Interactive step-by-step tutorial walkthrough dialog with progress bar,
 * Skip, Revisit, Back/Next controls, and direct action deep-links.
 */
export function TutorialModal({
  tutorial,
  initialStepIndex = 0,
  onClose,
  onStepChange,
  onSkip,
  onComplete,
}) {
  const { t } = useLanguage();
  const [stepIndex, setStepIndex] = useState(() =>
    Math.min(
      Math.max(0, initialStepIndex),
      Math.max(0, (tutorial?.steps?.length || 1) - 1)
    )
  );

  if (!tutorial) return null;

  const steps = tutorial.steps || [];
  const totalSteps = steps.length;
  const activeStep = steps[stepIndex] || steps[0];
  const progressPct = totalSteps > 0 ? Math.round(((stepIndex + 1) / totalSteps) * 100) : 100;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= totalSteps - 1;

  const goToStep = (nextIdx) => {
    setStepIndex(nextIdx);
    onStepChange?.(tutorial.id, nextIdx);
  };

  return (
    <Modal
      isOpen={Boolean(tutorial)}
      onClose={onClose}
      title={tutorial.title}
      description={tutorial.description}
      maxWidth="max-w-lg"
    >
      <div className="space-y-5">
        {tutorial.difficultyLabel || tutorial.estimatedMinutes ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {tutorial.difficultyLabel ? (
              <Badge variant="neutral">{tutorial.difficultyLabel}</Badge>
            ) : null}
            {tutorial.estimatedMinutes ? (
              <span>
                ~{tutorial.estimatedMinutes} {t('help.minutesUnit', 'min read')}
              </span>
            ) : null}
          </div>
        ) : null}

        {tutorial.writtenGuide ? (
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-700">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#0F2942]">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('help.writtenOverviewHeading', 'Written guide overview')}</span>
            </div>
            <p>{tutorial.writtenGuide}</p>
          </div>
        ) : null}

        {/* Progress Indicator */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold text-[#0F2942]">
              {t('help.stepLabel', 'Step')} {stepIndex + 1} {t('help.ofLabel', 'of')}{' '}
              {totalSteps}
            </span>
            <Badge variant="primary">{progressPct}%</Badge>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('help.tutorialProgressAria', 'Tutorial progress')}
          >
            <div
              className="h-full bg-[#0A66C2] transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Active Step Content */}
        {activeStep ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#0F2942]">
              {activeStep.title}
            </h3>
            <p className="text-sm leading-relaxed text-slate-700">
              {activeStep.detail}
            </p>
            {activeStep.actionTo ? (
              <div>
                <Link to={activeStep.actionTo} onClick={onClose}>
                  <Button variant="outline" size="sm" rightIcon={ExternalLink}>
                    {activeStep.actionLabel || 'Open Screen'}
                  </Button>
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 pt-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={SkipForward}
            onClick={() => {
              onSkip?.(tutorial.id);
              onClose?.();
            }}
          >
            {t('help.skipTutorialBtn', 'Skip Tutorial')}
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={ArrowLeft}
              disabled={isFirst}
              onClick={() => goToStep(stepIndex - 1)}
            >
              {t('buttons.back', 'Back')}
            </Button>

            {isLast ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={CheckCircle2}
                onClick={() => {
                  onComplete?.(tutorial.id);
                  onClose?.();
                }}
              >
                {t('help.finishTutorialBtn', 'Finish Tutorial')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                rightIcon={ArrowRight}
                onClick={() => goToStep(stepIndex + 1)}
              >
                {t('help.nextStepBtn', 'Next Step')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
