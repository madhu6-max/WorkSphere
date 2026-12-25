import { useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PasswordInput } from '../../../shared/components/common/PasswordInput';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';

/**
 * Password Reset page (/reset-password) triggered from Supabase email recovery links.
 */
export function ResetPasswordPage() {
  const { isLoading, isAuthenticated, isOnboardingComplete, updatePassword } = useAuth();
  const { t } = useLanguage();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (isLoading) {
    return <LoadingState label={t('auth.verifyingRecovery', 'Verifying recovery link...')} />;
  }

  if (!isAuthenticated) {
    return (
      <Card padding="lg">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            {t('auth.recoveryUnavailableTitle', 'Recovery session unavailable')}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {t(
              'auth.recoveryUnavailableDesc',
              'This password reset link is missing, expired, or already used. Please request a new password reset email.'
            )}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link to="/forgot-password">
              <Button variant="primary" className="w-full">
                {t('auth.requestNewResetLink', 'Request New Reset Link')}
              </Button>
            </Link>
            <Link to="/login">
              <Button variant="outline" className="w-full">
                {t('auth.backToSignIn', 'Back to Sign In')}
              </Button>
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  if (isSuccess) {
    const nextPath = isOnboardingComplete ? '/dashboard' : '/onboarding';
    return (
      <Card padding="lg">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            {t('auth.passwordUpdatedTitle', 'Password updated')}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {t(
              'auth.passwordUpdatedDesc',
              'Your password has been changed and your session is active.'
            )}
          </p>
          <div className="mt-6">
            <Link to={nextPath}>
              <Button variant="primary" className="w-full">
                {isOnboardingComplete
                  ? t('auth.continueToDashboard', 'Continue to Dashboard')
                  : t('auth.continueToOnboarding', 'Continue to Onboarding')}
              </Button>
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  const validate = () => {
    const errors = {};
    if (!password) {
      errors.password = t('auth.createPassErr', 'New password is required.');
    } else if (password.length < 8) {
      errors.password = t('auth.minPassErr', 'Password must be at least 8 characters.');
    }
    if (!confirmPassword) {
      errors.confirmPassword = t('auth.confirmPassErr', 'Please confirm your new password.');
    } else if (password !== confirmPassword) {
      errors.confirmPassword = t('auth.mismatchPassErr', 'Passwords do not match.');
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      await updatePassword(password);
      setIsSuccess(true);
    } catch (error) {
      setSubmitError(error?.message || t('auth.genericSignInErr', 'Unable to update password. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card padding="lg">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-slate-900">
          {t('auth.setNewPasswordTitle', 'Set a new password')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t('auth.setNewPasswordDesc', 'Choose a strong password for your WORKSPHERE account.')}
        </p>
      </div>

      {submitError ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{submitError}</p>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <PasswordInput
          name="password"
          autoComplete="new-password"
          label={t('auth.newPasswordLabel', 'New password')}
          placeholder={t('auth.newPasswordPlaceholder', 'Enter new password')}
          hint={t('auth.min8CharsHint', 'Minimum 8 characters.')}
          value={password}
          error={fieldErrors.password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <PasswordInput
          name="confirmPassword"
          autoComplete="new-password"
          label={t('auth.confirmNewPasswordLabel', 'Confirm new password')}
          placeholder={t('auth.confirmPasswordPlaceholder', 'Re-enter new password')}
          value={confirmPassword}
          error={fieldErrors.confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />

        <Button
          type="submit"
          variant="primary"
          className="w-full"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? t('auth.updatingPassword', 'Updating Password...')
            : t('auth.updatePasswordBtn', 'Update Password')}
        </Button>
      </form>
    </Card>
  );
}
