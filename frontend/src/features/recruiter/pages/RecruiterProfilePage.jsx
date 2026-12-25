import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Circle,
  Globe,
  Info,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { SearchableSelect } from '../../../shared/components/common/SearchableSelect';
import { Select } from '../../../shared/components/common/Select';
import { TrustAndReviewsSection } from '../../verification/components/TrustAndReviewsSection';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { RECRUITER_TYPE_OPTIONS } from '../../onboarding/services/onboardingService';
import {
  computeRecruiterCompletionFromDb,
  fetchActiveCountries,
  saveRecruiterProfile,
} from '../../profile-settings/services/profileService';
import { formatEnumLabel } from '../../../shared/utils/formatters';
import { mapVerificationRecordToSimpleStatus } from '../../verification/utils/contextualVerification';
import { localizeCountryName } from '../../../shared/utils/referenceLocalization';

/**
 * Complete Recruiter Profile Editor (/recruiter/profile) backed by
 * public.recruiter_profiles and public.profiles (contact info).
 */
export function RecruiterProfilePage() {
  const { user, profile, recruiterProfile, refreshAccountData } = useAuth();
  const { t, language } = useLanguage();

  const [countries, setCountries] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [recruiterType, setRecruiterType] = useState(
    () => recruiterProfile?.recruiter_type || 'INDIVIDUAL'
  );
  const [businessName, setBusinessName] = useState(
    () => recruiterProfile?.business_name || ''
  );
  const [description, setDescription] = useState(
    () => recruiterProfile?.description || ''
  );
  const [countryCode, setCountryCode] = useState(
    () => recruiterProfile?.country_code || profile?.country_code || ''
  );
  const [city, setCity] = useState(() => recruiterProfile?.city || '');
  const [website, setWebsite] = useState(() => recruiterProfile?.website || '');

  const [contactName, setContactName] = useState(() => profile?.full_name || '');
  const [contactPhone, setContactPhone] = useState(() => profile?.phone || '');

  const [fieldErrors, setFieldErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetchActiveCountries()
      .then((list) => {
        if (!active) return;
        setCountries(list);
        setLoadError('');
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err?.message || 'Unable to load country options.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Computed strictly from saved DB records (profile + recruiterProfile)
  const completion = useMemo(
    () => computeRecruiterCompletionFromDb({ profile, recruiterProfile }),
    [profile, recruiterProfile]
  );

  const countryOptions = useMemo(
    () =>
      countries.map((c) => ({
        value: c.country_code,
        label: `${localizeCountryName(c, language)} (${c.country_code})`,
        keywords: `${c.country_name || ''} ${c.country_code}`,
      })),
    [countries, language]
  );

  const isOrgOrBusiness =
    recruiterType === 'BUSINESS' || recruiterType === 'ORGANIZATION';

  const validate = () => {
    const errors = {};
    if (!contactName.trim() || contactName.trim().length < 2) {
      errors.contactName = 'Contact name is required (at least 2 characters).';
    }
    if (isOrgOrBusiness && !businessName.trim()) {
      errors.businessName =
        recruiterType === 'BUSINESS'
          ? 'Business name is required for Business accounts.'
          : 'Organization name is required for Organization accounts.';
    }
    if (website.trim() && !/^https?:\/\/.+/i.test(website.trim())) {
      errors.website = 'Website URL must start with http:// or https://.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaveError('');
    setSaveSuccess('');
    if (!validate()) return;

    setIsSaving(true);
    try {
      await saveRecruiterProfile({
        contact: {
          fullName: contactName,
          phone: contactPhone,
        },
        recruiter: {
          recruiterType,
          businessName,
          description,
          countryCode,
          city,
          website,
        },
      });
      await refreshAccountData();
      setSaveSuccess('Recruiter profile saved.');
    } catch (err) {
      setSaveError(err?.message || 'Unable to save recruiter profile.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('profile.loadingRecruiter', 'Loading your recruiter profile...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('profile.recruiterTitle', 'Recruiter Profile')}
        description={t(
          'profile.recruiterSubtitle',
          'Manage your organization, contact details, and verification status.'
        )}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={completion.percentage === 100 ? 'success' : 'navy'}>
              {completion.percentage}%
            </Badge>
            <Badge variant={mapVerificationRecordToSimpleStatus(
              recruiterProfile?.verification_status && recruiterProfile.verification_status !== 'UNVERIFIED'
                ? { verification_status: recruiterProfile.verification_status }
                : null
            ).badgeVariant}>
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              {mapVerificationRecordToSimpleStatus(
                recruiterProfile?.verification_status && recruiterProfile.verification_status !== 'UNVERIFIED'
                  ? { verification_status: recruiterProfile.verification_status }
                  : null
              ).label}
            </Badge>
          </div>
        }
      />

      {loadError ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      ) : null}

      {/* Saved DB Recruiter Completion Card */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0F2942]">
              {t('profile.recruiterCompletion', 'Recruiter Profile Completion')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Calculated from your saved database records.
            </p>
          </div>
          <Badge variant={completion.percentage === 100 ? 'success' : 'navy'}>
            {completion.completedCount} of {completion.totalChecks} completed ({completion.percentage}%)
          </Badge>
        </div>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-[#0F2942] transition-all"
            style={{ width: `${completion.percentage}%` }}
          />
        </div>

        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {completion.checks.map((item) => (
            <li key={item.label} className="flex items-center gap-2 text-xs text-slate-700">
              {item.done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      </Card>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* 1. Recruiter Entity Type & Details */}
        <Card>
          <CardHeader
            title="1. Recruiter Identity"
            subtitle={t('residualUi.recruiterIdentitySub', 'Stored in public.recruiter_profiles. Fields adapt based on recruiter type.')}
            action={<Building2 className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />}
          />

          <div className="mt-4 space-y-4">
            <Select
              name="recruiterType"
              label={t('onboarding.roleSetupTitle', 'Recruiter type')}
              value={recruiterType}
              options={RECRUITER_TYPE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: formatEnumLabel(opt.value, t),
              }))}
              onChange={(e) => {
                setSaveSuccess('');
                setRecruiterType(e.target.value);
              }}
              required
            />

            {isOrgOrBusiness ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  name="businessName"
                  label={
                    recruiterType === 'BUSINESS'
                      ? 'Business name'
                      : 'Organization name'
                  }
                  placeholder={
                    recruiterType === 'BUSINESS'
                      ? 'e.g. Apex Electrical Services'
                      : 'e.g. Community Skill Foundation'
                  }
                  value={businessName}
                  error={fieldErrors.businessName}
                  onChange={(e) => {
                    setSaveSuccess('');
                    setBusinessName(e.target.value);
                  }}
                  required
                />

                <Input
                  name="website"
                  type="url"
                  label={t('profileUi.officialWebsite', 'Official website (optional)')}
                  placeholder="https://example.com"
                  leftIcon={Globe}
                  value={website}
                  error={fieldErrors.website}
                  onChange={(e) => {
                    setSaveSuccess('');
                    setWebsite(e.target.value);
                  }}
                />
              </div>
            ) : (
              <Input
                name="website"
                type="url"
                label={t('profileUi.portfolioLink', 'Personal / portfolio link (optional)')}
                placeholder="https://example.com"
                leftIcon={Globe}
                value={website}
                error={fieldErrors.website}
                onChange={(e) => {
                  setSaveSuccess('');
                  setWebsite(e.target.value);
                }}
              />
            )}

            <div>
              <label
                htmlFor="recruiter-bio"
                className="block text-sm font-medium text-slate-700"
              >
                {isOrgOrBusiness
                  ? 'About your business or organization'
                  : 'About your hiring needs'}
              </label>
              <textarea
                id="recruiter-bio"
                rows={4}
                value={description}
                onChange={(e) => {
                  setSaveSuccess('');
                  setDescription(e.target.value);
                }}
                placeholder={
                  isOrgOrBusiness
                    ? 'Describe what your business/organization does and the types of roles you hire for.'
                    : 'Briefly describe the household or personal work you hire for.'
                }
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
              />
            </div>
          </div>
        </Card>

        {/* 2. Contact & Location */}
        <Card>
          <CardHeader
            title="2. Contact &amp; Location"
            subtitle={t('residualUi.recruiterContactSub', 'Contact name and phone update public.profiles; location updates public.recruiter_profiles.')}
          />

          <div className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                name="contactName"
                label={t('profileUi.contactNameLabel', 'Recruiter / contact name')}
                leftIcon={User}
                value={contactName}
                error={fieldErrors.contactName}
                onChange={(e) => {
                  setSaveSuccess('');
                  setContactName(e.target.value);
                }}
                required
              />

              <Input
                name="contactPhone"
                type="tel"
                label={t('profileUi.contactPhoneLabel', 'Contact phone number')}
                placeholder={t('residualUi.phonePlaceholder', 'e.g. +91 98765 43210')}
                leftIcon={Phone}
                value={contactPhone}
                onChange={(e) => {
                  setSaveSuccess('');
                  setContactPhone(e.target.value);
                }}
              />

              <SearchableSelect
                name="countryCode"
                label={t('jobs.countryLabel', 'Country')}
                value={countryCode}
                options={countryOptions}
                placeholder={t('location.selectCountryPlaceholder', 'Select ISO country...')}
                searchPlaceholder={t('location.searchCountryPlaceholder', 'Search country name or ISO code...')}
                onChange={(e) => {
                  setSaveSuccess('');
                  setCountryCode(e.target.value);
                }}
              />

              <Input
                name="city"
                label={t('profileUi.cityLocationLabel', 'City / Location')}
                placeholder={t('residualUi.recruiterCityPlaceholder', 'e.g. Pune, Nairobi, London')}
                leftIcon={MapPin}
                value={city}
                onChange={(e) => {
                  setSaveSuccess('');
                  setCity(e.target.value);
                }}
              />
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <p>
                Account email (<code>{user?.email}</code>) is managed by Supabase Auth,
                and <code>verification_status</code> is read-only under client RLS.
              </p>
            </div>
          </div>
        </Card>

        {saveError ? (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{saveError}</p>
          </div>
        ) : null}

        {saveSuccess ? (
          <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <p>{saveSuccess}</p>
          </div>
        ) : null}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            leftIcon={Save}
            disabled={isSaving}
          >
            {isSaving ? t('buttons.saving', 'Saving...') : t('buttons.saveChanges', 'Save Recruiter Profile')}
          </Button>
        </div>
      </form>

      {/* Recruiter Trust, Verification & Employment Reviews */}
      <TrustAndReviewsSection
        userId={user?.id}
        recruiterVerificationStatus={recruiterProfile?.verification_status || null}
        roleLabel="Recruiter Profile"
      />
    </div>
  );
}
