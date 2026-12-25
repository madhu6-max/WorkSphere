import { useState } from 'react';
import { AlertCircle, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { PasswordInput } from '../../../shared/components/common/PasswordInput';
import { BrandLogo } from '../../../shared/layouts/BrandLogo';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';

function formatLoginError(error, t) {
  const message = error?.message || '';
  if (message.toLowerCase().includes('email not confirmed')) {
    return t(
      'auth.confirmEmailLoginErr',
      'Please confirm your email address using the link sent to your inbox before signing in.'
    );
  }
  if (message.toLowerCase().includes('invalid login credentials')) {
    return t(
      'auth.invalidCredsErr',
      'Incorrect email or password. Please check your details and try again.'
    );
  }
  return message || t('auth.genericSignInErr', 'Unable to sign in. Please try again.');
}

/**
 * Screen 1: Sign In (/login) backed by Supabase Auth.
 */
export function LoginPage() {
  const { signIn } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validate = () => {
    const errors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      errors.email = t('auth.enterEmailErr', 'Enter your email address.');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = t('auth.validEmailErr', 'Enter a valid email address.');
    }
    if (!password) {
      errors.password = t('auth.enterPasswordErr', 'Enter your password.');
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
      await signIn({ email: email.trim(), password });
    } catch (error) {
      setSubmitError(formatLoginError(error, t));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card padding="lg" className="border-[#DCE1E7] shadow-sm">
      <div className="mb-6">
        <BrandLogo to="/" size="sm" className="mb-4" />
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F2942]">
          {t('auth.signInTitle', 'Welcome back')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t('auth.signInSubtitle', 'Sign in to find work, manage applications, or hire talent.')}
        </p>
      </div>

      {submitError ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{submitError}</p>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Input
          name="email"
          type="email"
          autoComplete="email"
          label={t('auth.emailLabel', 'Email')}
          placeholder={t('auth.emailPlaceholder', 'name@example.com')}
          leftIcon={Mail}
          value={email}
          error={fieldErrors.email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <PasswordInput
          name="password"
          autoComplete="current-password"
          label={t('auth.passwordLabel', 'Password')}
          placeholder={t('auth.passwordPlaceholder', 'Enter your password')}
          value={password}
          error={fieldErrors.password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <div className="flex items-center justify-end">
          <Link
            to="/forgot-password"
            className="text-xs font-medium text-[#0A66C2] hover:underline"
          >
            {t('auth.forgotPasswordLink', 'Forgot password?')}
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? t('auth.signingIn', 'Signing in...')
            : t('buttons.signIn', 'Sign in')}
        </Button>
      </form>

      <div className="mt-6 border-t border-slate-200 pt-5 text-center text-sm text-slate-600">
        {t('auth.newToWorksphere', 'New to WORKSPHERE?')}{' '}
        <Link to="/register" className="font-semibold text-[#0A66C2] hover:underline">
          {t('auth.createAccountLink', 'Create account')}
        </Link>
      </div>
    </Card>
  );
}
