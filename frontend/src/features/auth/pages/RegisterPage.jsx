import { useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { PasswordInput } from '../../../shared/components/common/PasswordInput';
import { BrandLogo } from '../../../shared/layouts/BrandLogo';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';

/**
 * Screen 1: Account Registration (/register) backed by Supabase Auth.
 */
export function RegisterPage() {
  const { signUp } = useAuth();
  const { t } = useLanguage();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validate = () => {
    const errors = {};
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      errors.fullName = t('auth.enterNameErr', 'Enter your full name.');
    } else if (trimmedName.length < 2) {
      errors.fullName = t('auth.minNameErr', 'Full name must be at least 2 characters.');
    }

    if (!trimmedEmail) {
      errors.email = t('auth.enterEmailErr', 'Enter your email address.');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = t('auth.validEmailErr', 'Enter a valid email address.');
    }

    if (!password) {
      errors.password = t('auth.createPassErr', 'Create a password.');
    } else if (password.length < 8) {
      errors.password = t('auth.minPassErr', 'Password must be at least 8 characters.');
    }

    if (!confirmPassword) {
      errors.confirmPassword = t('auth.confirmPassErr', 'Confirm your password.');
    } else if (password !== confirmPassword) {
      errors.confirmPassword = t('auth.mismatchPassErr', 'Passwords do not match.');
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');
    setConfirmationEmail('');
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const data = await signUp({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
      });

      if (!data?.session) {
        setConfirmationEmail(email.trim());
      }
    } catch (error) {
      setSubmitError(error?.message || t('auth.genericSignInErr', 'Unable to create account. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (confirmationEmail) {
    return (
      <Card padding="lg" className="border-[#DCE1E7] shadow-sm">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-[#0F2942]">
            {t('auth.inboxTitle', 'Check your inbox')}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {t('auth.inboxDescPre', 'We sent a confirmation link to')}{' '}
            <span className="font-semibold text-slate-900">{confirmationEmail}</span>.{' '}
            {t(
              'auth.inboxDescPost',
              'Confirm your email first, then sign in to choose how you want to use WORKSPHERE.'
            )}
          </p>
          <div className="mt-6">
            <Link to="/login">
              <Button variant="primary" size="lg" className="w-full">
                {t('auth.continueToSignIn', 'Continue to Sign in')}
              </Button>
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card padding="lg" className="border-[#DCE1E7] shadow-sm">
      <div className="mb-6">
        <BrandLogo to="/" size="sm" className="mb-4" />
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F2942]">
          {t('auth.registerTitle', 'Create your account')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t('auth.registerSubtitle', 'One account lets you find work, hire talent, or do both.')}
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
          name="fullName"
          type="text"
          autoComplete="name"
          label={t('auth.fullNameLabel', 'Full name')}
          placeholder={t('auth.fullNamePlaceholder', 'Your full name')}
          leftIcon={User}
          value={fullName}
          error={fieldErrors.fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
        />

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
          autoComplete="new-password"
          label={t('auth.passwordLabel', 'Password')}
          placeholder={t('auth.newPasswordPlaceholder', 'At least 8 characters')}
          value={password}
          error={fieldErrors.password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <PasswordInput
          name="confirmPassword"
          autoComplete="new-password"
          label={t('auth.confirmPasswordLabel', 'Confirm password')}
          placeholder={t('auth.confirmPasswordPlaceholder', 'Re-enter your password')}
          value={confirmPassword}
          error={fieldErrors.confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? t('auth.creatingAccount', 'Creating account...')
            : t('auth.createAccountLink', 'Create account')}
        </Button>
      </form>

      <div className="mt-6 border-t border-slate-200 pt-5 text-center text-sm text-slate-600">
        {t('auth.alreadyHaveAccount', 'Already have an account?')}{' '}
        <Link to="/login" className="font-semibold text-[#0A66C2] hover:underline">
          {t('buttons.signIn', 'Sign in')}
        </Link>
      </div>
    </Card>
  );
}
