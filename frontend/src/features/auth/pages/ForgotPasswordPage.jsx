import { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';

/**
 * Forgot Password email request page (/forgot-password) backed by Supabase Auth.
 */
export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [sentEmail, setSentEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');
    setFieldError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFieldError(t('auth.enterEmailErr', 'Email address is required.'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFieldError(t('auth.validEmailErr', 'Please enter a valid email address.'));
      return;
    }

    setIsSubmitting(true);
    try {
      await requestPasswordReset(trimmedEmail);
      setSentEmail(trimmedEmail);
    } catch (error) {
      setSubmitError(error?.message || t('auth.genericSignInErr', 'Unable to send reset instructions. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card padding="lg">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-slate-900">
          {t('auth.resetTitle', 'Reset your password')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t(
            'auth.resetSubtitle',
            'Enter your account email and we will send a password recovery link.'
          )}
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

      {sentEmail ? (
        <div
          role="status"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>
            {t(
              'auth.resetSentMsg',
              'If an account exists for that email, a password reset link has been sent. Open the link in your email to set a new password.'
            )}{' '}
            (<span className="font-semibold">{sentEmail}</span>)
          </p>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Input
          name="email"
          type="email"
          autoComplete="email"
          label={t('auth.emailLabel', 'Account email')}
          placeholder={t('auth.emailPlaceholder', 'you@example.com')}
          leftIcon={Mail}
          value={email}
          error={fieldError}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <Button
          type="submit"
          variant="primary"
          className="w-full"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? t('auth.sendingResetLink', 'Sending Reset Link...')
            : t('auth.sendResetLink', 'Send Reset Link')}
        </Button>
      </form>

      <div className="mt-6 border-t border-slate-100 pt-4 text-center">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#1D4ED8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('auth.backToSignIn', 'Back to Sign In')}
        </Link>
      </div>
    </Card>
  );
}
