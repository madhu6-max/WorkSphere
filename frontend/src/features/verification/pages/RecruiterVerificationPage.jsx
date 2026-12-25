import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { Select } from '../../../shared/components/common/Select';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  PROTOTYPE_VERIFICATION_STATUS,
  buildPrototypeFilePreview,
  getPrototypeRecruiterVerification,
  isPrototypeId,
  resolvePrototypeFilePreviewUrl,
  submitPrototypeCombinedVerification,
  subscribeToPrototypeChanges,
} from '../../profile-settings/services/prototypeStore';
import { fetchRecruiterVerificationWorkspace, submitCombinedRecruiterVerification, cancelCombinedVerification } from '../services/trustSafetyService';
import { RECRUITER_ASSOCIATION_OPTIONS } from '../utils/recruiterVerification';
import {
  mapVerificationRecordToSimpleStatus,
  resolveClientAccountRequirements,
} from '../utils/contextualVerification';
import { ContextualVerificationPanel } from '../components/ContextualVerificationPanel';

const STATUS_BADGE_MAP = {
  APPROVED: 'success',
  VERIFIED: 'success',
  SUBMITTED: 'warning',
  UNDER_REVIEW: 'primary',
  PENDING: 'warning',
  CHANGES_REQUESTED: 'warning',
  REJECTED: 'warning',
  NOT_SUBMITTED: 'neutral',
};

function formatCombinedStatusLabel(status, t) {
  return mapVerificationRecordToSimpleStatus(
    status && status !== 'NOT_SUBMITTED' ? { verification_status: status } : null,
    Date.now(),
    t
  ).label;
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function CompactFilePreview({
  fileEntry,
  disabled,
  onReplace,
  onRemove,
  accept = '.pdf,.jpg,.jpeg,.png,.webp',
}) {
  const previewUrl = resolvePrototypeFilePreviewUrl(fileEntry);
  const isImage = (fileEntry?.type || '').startsWith('image/');
  const isPdf = (fileEntry?.type || '') === 'application/pdf';

  return (
    <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          {isImage ? (
            <ImageIcon className="h-4 w-4 shrink-0 text-[var(--ws-accent-text)]" />
          ) : (
            <FileText className="h-4 w-4 shrink-0 text-[var(--ws-accent-text)]" />
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[var(--ws-text)]">
              {fileEntry.name}
            </p>
            <p className="text-xs text-[var(--ws-text-muted)]">
              {formatFileSize(fileEntry.size)}
            </p>
          </div>
        </div>

        {!disabled ? (
          <div className="flex items-center gap-2">
            {onReplace ? (
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)]">
                <RefreshCw className="h-3 w-3" />
                Replace
                <input
                  type="file"
                  accept={accept}
                  onChange={onReplace}
                  className="sr-only"
                />
              </label>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                onClick={onRemove}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] px-2.5 py-1 text-xs font-medium text-[var(--ws-danger-text)] cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {previewUrl ? (
        <div className="overflow-hidden rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface)]">
          {isImage ? (
            <img
              src={previewUrl}
              alt={fileEntry.name}
              className="max-h-48 w-full object-contain"
            />
          ) : isPdf ? (
            <iframe
              title={fileEntry.name}
              src={previewUrl}
              className="h-48 w-full"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Clean Combined Recruiter Verification Page (/recruiter/verification):
 * Collects Identity, Company, and Physical Business verification inside one form
 * with a single "Submit for Verification" action.
 */
export function RecruiterVerificationPage() {
  const { user, profile, recruiterProfile, refreshAccountData } = useAuth();
  const { t } = useLanguage();
  const userId = user?.id;

  const [dbWorkspace, setDbWorkspace] = useState(null);
  const demo = isPrototypeId(userId);
  const [protoVerif, setProtoVerif] = useState(() => getPrototypeRecruiterVerification(demo ? userId : null));
  const [isLoading, setIsLoading] = useState(() => Boolean(userId));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  // Section 1: Identity Verification
  const [fullNameAsPerId, setFullNameAsPerId] = useState(
    () => protoVerif.identity.fullNameAsPerId || profile?.full_name || ''
  );
  const [identityFiles, setIdentityFiles] = useState(() => protoVerif.identity.files || []);
  const [identityConfirmed, setIdentityConfirmed] = useState(() =>
    Boolean(protoVerif.identity.mockAadhaarAck)
  );

  // Section 2: Company Verification
  const [companyName, setCompanyName] = useState(
    () => protoVerif.company.companyName || recruiterProfile?.business_name || ''
  );
  const [registrationNumber, setRegistrationNumber] = useState(
    () => protoVerif.company.registrationNumber || ''
  );
  const [officialWebsite, setOfficialWebsite] = useState(
    () => protoVerif.company.officialWebsite || recruiterProfile?.website || ''
  );
  const [officialCompanyEmail, setOfficialCompanyEmail] = useState(
    () => protoVerif.company.officialCompanyEmail || ''
  );
  const [companyAddress, setCompanyAddress] = useState(
    () => protoVerif.company.companyAddress || ''
  );
  const [recruiterAssociation, setRecruiterAssociation] = useState(
    () => protoVerif.company.recruiterAssociation || RECRUITER_ASSOCIATION_OPTIONS[0]
  );
  const [companyFiles, setCompanyFiles] = useState(() => protoVerif.company.files || []);

  // Section 3: Physical Business Verification
  const [businessAddress, setBusinessAddress] = useState(
    () => protoVerif.physical.businessAddress || ''
  );
  const [city, setCity] = useState(
    () => protoVerif.physical.city || recruiterProfile?.city || ''
  );
  const [stateRegion, setStateRegion] = useState(
    () => protoVerif.physical.stateRegion || ''
  );
  const [postalCode, setPostalCode] = useState(
    () => protoVerif.physical.postalCode || ''
  );
  const [physicalPhotos, setPhysicalPhotos] = useState(() => protoVerif.physical.files || []);

  const syncFromStore = useCallback(() => {
    if (!demo || !userId) return;
    setProtoVerif(getPrototypeRecruiterVerification(userId));
  }, [userId, demo]);

  useEffect(() => {
    const unsub = subscribeToPrototypeChanges(syncFromStore);
    return () => unsub();
  }, [syncFromStore]);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    fetchRecruiterVerificationWorkspace(userId)
      .then((ws) => {
        if (active) setDbWorkspace(ws);
      })
      .catch(err => { if(active) setFormError(err.message || 'Unable to load verification status.'); })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const combinedRecord = (dbWorkspace?.records || []).find(r=>r.verification_type==='COMBINED_RECRUITER_VERIFICATION');
  const incomplete = combinedRecord?.verification_status==='PENDING' && combinedRecord.submission_payload?.evidenceUploadComplete!==true;
  const effectiveStatus = demo ? protoVerif.status || 'NOT_SUBMITTED' :
    dbWorkspace?.isFullyVerified ? 'APPROVED' :
    incomplete ? 'NOT_SUBMITTED' :
    combinedRecord?.verification_status==='VERIFIED' ? 'EXPIRED' : combinedRecord?.verification_status || 'NOT_SUBMITTED';

  const recruiterType = recruiterProfile?.recruiter_type || 'BUSINESS';
  const recruiterCountry = recruiterProfile?.country_code || profile?.country_code || '';
  const isIndividualRecruiter = recruiterType === 'INDIVIDUAL';
  const isIndiaAccount = String(recruiterCountry || '').toUpperCase() === 'IN';
  const accountGuidance = resolveClientAccountRequirements({
    hasWorkerRole: false,
    hasRecruiterRole: true,
    recruiterType,
    countryCode: recruiterCountry,
    jurisdiction: recruiterProfile?.city || profile?.city || '',
  });

  const isApproved = effectiveStatus === PROTOTYPE_VERIFICATION_STATUS.APPROVED;
  const isResubmittable =
    effectiveStatus === PROTOTYPE_VERIFICATION_STATUS.REJECTED ||
    effectiveStatus === PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED;
  const isLockedSubmitted =
    effectiveStatus === PROTOTYPE_VERIFICATION_STATUS.SUBMITTED ||
    effectiveStatus === PROTOTYPE_VERIFICATION_STATUS.UNDER_REVIEW || effectiveStatus === 'PENDING';

  const isReadOnly = isApproved || isLockedSubmitted;

  const handleSingleFileChange = async (event, setter) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFormError('');
    try {
      const preview = await buildPrototypeFilePreview(file);
      setter([demo ? preview : {...preview, rawFile:file}]);
    } catch (err) {
      setFormError(err?.message || 'Unable to attach file.');
    }
  };

  const handlePhotosUpload = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;
    setFormError('');
    try {
      const previews = [];
      for (const file of files.slice(0, 6)) {
        if (!(file.type || '').startsWith('image/')) {
          throw new Error('Business photographs must be JPG, PNG, or WEBP images.');
        }
        const preview = await buildPrototypeFilePreview(file);
        previews.push(demo ? preview : {...preview,rawFile:file});
      }
      setPhysicalPhotos((prev) => [...prev, ...previews].slice(0, 6));
    } catch (err) {
      setFormError(err?.message || 'Unable to attach business photographs.');
    }
  };

  const handleSubmitApplication = async (event) => {
    event.preventDefault();
    setFormError('');
    setFormSuccess('');

    if (!fullNameAsPerId.trim()) {
      setFormError('Enter your full name in Identity Verification.');
      return;
    }
    if (identityFiles.length === 0) {
      setFormError('Upload an identity document before submitting.');
      return;
    }
    if (!identityConfirmed) {
      setFormError('Confirm the identity declaration checkbox before submitting.');
      return;
    }
    if (!isIndividualRecruiter && (!companyName.trim() || !registrationNumber.trim())) {
      setFormError('Enter your company or organization name and registration details.');
      return;
    }
    if (!isIndividualRecruiter && companyFiles.length === 0) {
      setFormError('Upload your company or organization registration document before submitting.');
      return;
    }
    if (!businessAddress.trim() || !city.trim()) {
      setFormError('Enter your address and city.');
      return;
    }
    if (!isIndividualRecruiter && physicalPhotos.length === 0) {
      setFormError('Upload at least one workplace photograph before submitting.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (demo) {
      submitPrototypeCombinedVerification(userId, {
        identity: {
          fullNameAsPerId: fullNameAsPerId.trim(),
          mockAadhaarAck: true,
          mockPanAck: true,
          mockSelfieAck: true,
          files: identityFiles,
        },
        company: {
          companyName: companyName.trim(),
          registrationNumber: registrationNumber.trim(),
          officialWebsite: officialWebsite.trim(),
          officialCompanyEmail: officialCompanyEmail.trim(),
          companyAddress: companyAddress.trim(),
          recruiterAssociation,
          files: companyFiles,
        },
        physical: {
          businessAddress: businessAddress.trim(),
          city: city.trim(),
          stateRegion: stateRegion.trim(),
          postalCode: postalCode.trim(),
          files: physicalPhotos,
        },
      });
      syncFromStore();
      } else {
        const files = [
          {file:identityFiles[0]?.rawFile,kind:'IDENTITY_DOCUMENT'},
          ...(!isIndividualRecruiter ? [{file:companyFiles[0]?.rawFile,kind:'BUSINESS_REGISTRATION'}, ...physicalPhotos.map(p=>({file:p.rawFile,kind:'WORKPLACE_PHOTO'}))] : [])
        ];
        if (files.some(f=>!f.file)) throw new Error('Select the original files again.');
        await submitCombinedRecruiterVerification({
          fullNameAsPerId,identityConfirmed,companyName,registrationNumber,officialWebsite,officialCompanyEmail,companyAddress,recruiterAssociation,businessAddress,city,stateRegion,postalCode
        },files);
        setDbWorkspace(await fetchRecruiterVerificationWorkspace(userId));
        setIdentityFiles([]);setCompanyFiles([]);setPhysicalPhotos([]);
      }
      await refreshAccountData().catch(() => {});
      setFormSuccess('Verification application submitted for Administrator review.');
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFormError(err?.message || 'Unable to submit verification application.');
      if(!demo) fetchRecruiterVerificationWorkspace(userId).then(setDbWorkspace).catch(()=>{});
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('common.loading', 'Loading verification...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('verif.recruiterVerifTitle', 'Recruiter Verification')}
        description={t(
          'verif.recruiterVerifDesc',
          'Provide details tailored to {country} ({type}).',
          {
            country: accountGuidance.countryName,
            type: t(`enums.${recruiterType}`, recruiterType),
          }
        )}
        badge={
          <Badge variant={STATUS_BADGE_MAP[effectiveStatus] || 'neutral'}>
            {formatCombinedStatusLabel(effectiveStatus, t)}
          </Badge>
        }
        actions={
          isApproved ? (
            <Link to="/recruiter/jobs/create">
              <Button variant="primary" size="sm">
                {t('nav.postJob', 'Post a Job')}
              </Button>
            </Link>
          ) : null
        }
      />

      {/* Verified Confirmation */}
      {isApproved ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-4 text-sm text-[var(--ws-success-text)]"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {t('verif.recruiterVerifiedTitle', 'Recruiter Verified')}
              </p>
              <p className="text-xs opacity-90">
                {t(
                  'verif.recruiterVerifiedDesc',
                  'Your verification application has been approved.'
                )}
              </p>
            </div>
          </div>
          <Link to="/recruiter/jobs/create">
            <Button variant="primary" size="sm">
              {t('nav.postJob', 'Post a Job')}
            </Button>
          </Link>
        </div>
      ) : null}

      {/* Rejection or Changes Requested Notice */}
      {incomplete && !demo ? <Button type="button" disabled={isSubmitting} onClick={async()=>{try{await cancelCombinedVerification(combinedRecord.id);setDbWorkspace(await fetchRecruiterVerificationWorkspace(userId));setFormSuccess('Unfinished upload cancelled.');}catch(err){setFormError(err.message);}}}>Cancel unfinished upload</Button> : null}
      {isResubmittable && (demo ? protoVerif.reviewNotes : combinedRecord?.notes) ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-4 text-sm text-[var(--ws-warning-text)]"
        >
          <p className="font-semibold">
            {effectiveStatus === PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED
              ? 'Changes needed'
              : 'Application needs updates before approval'}
          </p>
          <p className="mt-1 text-xs">{demo ? protoVerif.reviewNotes : combinedRecord?.notes}</p>
          <p className="mt-1 text-xs opacity-80">
            Update the highlighted information or document below and click Resubmit for Verification.
          </p>
        </div>
      ) : null}

      {/* Contextual Checklist for Live Database Verification Records */}
      {dbWorkspace?.records?.length > 0 ? (
        <Card padding="md" className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ws-text)]">
              Account Verification Status ({accountGuidance.countryName})
            </h2>
            <p className="text-xs text-[var(--ws-text-muted)]">
              Each check explains why it is needed for your account type and country.
            </p>
          </div>
          <ContextualVerificationPanel
            requirements={accountGuidance.requirements}
            records={dbWorkspace.records}
            documentStorageConfigured={Boolean(dbWorkspace.documentStorageConfigured)}
            countryCode={recruiterCountry}
            jurisdiction={recruiterProfile?.city || profile?.city || ''}
            onSubmitted={async () => {
              const refreshed = await fetchRecruiterVerificationWorkspace(userId).catch(() => null);
              if (refreshed) setDbWorkspace(refreshed);
            }}
          />
        </Card>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3.5 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{formError}</p>
        </div>
      ) : null}

      {formSuccess ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-3.5 text-sm text-[var(--ws-success-text)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{formSuccess}</p>
        </div>
      ) : null}

      {/* Single Combined Verification Form */}
      <form onSubmit={handleSubmitApplication} className="space-y-6">
        <Card padding="lg" className="space-y-8">
          {/* 1. Identity Verification */}
          <section aria-labelledby="sec-identity" className="space-y-4">
            <div className="border-b border-[var(--ws-border)] pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                <h2 id="sec-identity" className="text-base font-semibold text-[var(--ws-text)]">
                  {t('verif.sec1Title', '1. Identity Verification')}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[var(--ws-text-muted)]">
                Why requested: Confirms a real person manages this hiring account without collecting sensitive raw ID numbers.
              </p>
            </div>

            <Input
              label={t('verifForm.fullNameAsOnId', 'Full name (as on ID)')}
              placeholder={t('attrUi.enterFullNamePlaceholder', 'Enter full name')}
              value={fullNameAsPerId}
              onChange={(e) => setFullNameAsPerId(e.target.value)}
              disabled={isReadOnly}
              required
            />

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[var(--ws-text)]">
                Identity document (PDF, JPG, PNG, WEBP — max 5 MB)
              </label>

              {identityFiles.length === 0 ? (
                <label className="flex cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-4 py-5 text-sm font-medium text-[var(--ws-text)] hover:border-[var(--ws-accent)]">
                  <Upload className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                  <span>Upload ID document</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    disabled={isReadOnly}
                    onChange={(e) => handleSingleFileChange(e, setIdentityFiles)}
                    className="sr-only"
                  />
                </label>
              ) : (
                identityFiles.map((fileEntry) => (
                  <CompactFilePreview
                    key={fileEntry.id}
                    fileEntry={fileEntry}
                    disabled={isReadOnly}
                    onReplace={(e) => handleSingleFileChange(e, setIdentityFiles)}
                    onRemove={() => setIdentityFiles([])}
                  />
                ))
              )}
            </div>

            <label className="flex items-start gap-2.5 text-sm text-[var(--ws-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={identityConfirmed}
                disabled={isReadOnly}
                onChange={(e) => setIdentityConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm these identity details belong to me.{' '}
                <span className="text-xs text-[var(--ws-text-muted)]">
                  (Simulated prototype check — live external KYC providers are not connected; use non-sensitive test files.)
                </span>
              </span>
            </label>
          </section>

          {/* 2. Company / Organization Verification (omitted when Individual employer) */}
          {!isIndividualRecruiter ? (
          <section aria-labelledby="sec-company" className="space-y-4 border-t border-[var(--ws-border)] pt-6">
            <div className="border-b border-[var(--ws-border)] pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                <h2 id="sec-company" className="text-base font-semibold text-[var(--ws-text)]">
                  {recruiterType === 'ORGANIZATION'
                    ? t('verif.sec2OrgTitle', '2. Organization Verification')
                    : t('verif.sec2CompanyTitle', '2. Company Verification')}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[var(--ws-text-muted)]">
                Why requested: Confirms your business or organization is active in {accountGuidance.countryName}.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label={t('verifForm.companyBusinessName', 'Company / Business Name')}
                placeholder={t('attrUi.orgNamePlaceholder', 'e.g., Aurora Systems')}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                disabled={isReadOnly}
                required
              />
              <Input
                label={
                  isIndiaAccount
                    ? 'Registration Details (GSTIN / CIN / Shops & Establishments / License)'
                    : 'Business Registration or Operating License Reference'
                }
                placeholder={t('attrUi.licenseRefPlaceholder', 'Registration or license reference')}
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value)}
                disabled={isReadOnly}
                required
              />
              <Input
                label={t('verifForm.officialWebsite', 'Official Website')}
                placeholder="https://example.com"
                value={officialWebsite}
                onChange={(e) => setOfficialWebsite(e.target.value)}
                disabled={isReadOnly}
              />
              <Input
                label={t('verifForm.officialCompanyEmail', 'Official Company Email')}
                placeholder={t('attrUi.companyEmailPlaceholder', 'hr@company.com')}
                value={officialCompanyEmail}
                onChange={(e) => setOfficialCompanyEmail(e.target.value)}
                disabled={isReadOnly}
              />
              <Input
                label={t('verifForm.registeredCompanyAddress', 'Registered Company Address')}
                placeholder={t('attrUi.companyAddressPlaceholder', 'Street, City, State')}
                value={companyAddress}
                onChange={(e) => setCompanyAddress(e.target.value)}
                disabled={isReadOnly}
              />
              <Select
                label={t('verifForm.yourAssociation', 'Your Association')}
                value={recruiterAssociation}
                onChange={(e) => setRecruiterAssociation(e.target.value)}
                disabled={isReadOnly}
                options={RECRUITER_ASSOCIATION_OPTIONS.map((opt) => ({
                  value: opt,
                  label: opt,
                }))}
              />
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[var(--ws-text)]">
                Company registration document (PDF, JPG, PNG, WEBP — max 5 MB)
              </label>

              {companyFiles.length === 0 ? (
                <label className="flex cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-4 py-5 text-sm font-medium text-[var(--ws-text)] hover:border-[var(--ws-accent)]">
                  <Upload className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                  <span>Upload registration certificate</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    disabled={isReadOnly}
                    onChange={(e) => handleSingleFileChange(e, setCompanyFiles)}
                    className="sr-only"
                  />
                </label>
              ) : (
                companyFiles.map((fileEntry) => (
                  <CompactFilePreview
                    key={fileEntry.id}
                    fileEntry={fileEntry}
                    disabled={isReadOnly}
                    onReplace={(e) => handleSingleFileChange(e, setCompanyFiles)}
                    onRemove={() => setCompanyFiles([])}
                  />
                ))
              )}
            </div>
          </section>
          ) : null}

          {/* 3. Workplace / Address Confirmation */}
          <section aria-labelledby="sec-physical" className="space-y-4 border-t border-[var(--ws-border)] pt-6">
            <div className="border-b border-[var(--ws-border)] pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                <h2 id="sec-physical" className="text-base font-semibold text-[var(--ws-text)]">
                  {isIndividualRecruiter
                    ? t('verif.sec2IndividualLocationTitle', '2. Employer Location Confirmation')
                    : t('verif.sec3Title', '3. Workplace Location Verification')}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[var(--ws-text-muted)]">
                Why requested: Confirms where work takes place when hiring for on-site roles.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Input
                  label={t('verifForm.businessAddress', 'Business Address')}
                  placeholder={t('attrUi.buildingStreetPlaceholder', 'Building name, street, landmark')}
                  value={businessAddress}
                  onChange={(e) => setBusinessAddress(e.target.value)}
                  disabled={isReadOnly}
                  required
                />
              </div>
              <Input
                label={t('verifForm.city', 'City')}
                placeholder={t('attrUi.cityExamplePlaceholder', 'e.g., Hyderabad')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={isReadOnly}
                required
              />
              <Input
                label={t('verifForm.stateRegion', 'State / Region')}
                placeholder={t('attrUi.stateExamplePlaceholder', 'e.g., Telangana')}
                value={stateRegion}
                onChange={(e) => setStateRegion(e.target.value)}
                disabled={isReadOnly}
              />
              <Input
                label={t('verifForm.postalCode', 'Postal Code')}
                placeholder={t('attrUi.postalExamplePlaceholder', 'e.g., 500081')}
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                disabled={isReadOnly}
              />
            </div>

            {!isIndividualRecruiter ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-medium text-[var(--ws-text)]">
                  Business photographs ({physicalPhotos.length}/6 uploaded — JPG, PNG, WEBP up to 5 MB)
                </label>
                {!isReadOnly && physicalPhotos.length > 0 && physicalPhotos.length < 6 ? (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)]">
                    <Upload className="h-3.5 w-3.5" />
                    Add Photos
                    <input
                      type="file"
                      multiple
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={handlePhotosUpload}
                      className="sr-only"
                    />
                  </label>
                ) : null}
              </div>

              {physicalPhotos.length === 0 ? (
                <label className="flex cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-4 py-5 text-sm font-medium text-[var(--ws-text)] hover:border-[var(--ws-accent)]">
                  <ImageIcon className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                  <span>Upload office or storefront photographs</span>
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp"
                    disabled={isReadOnly}
                    onChange={handlePhotosUpload}
                    className="sr-only"
                  />
                </label>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {physicalPhotos.map((fileEntry) => {
                    const imgUrl = resolvePrototypeFilePreviewUrl(fileEntry);
                    return (
                      <div
                        key={fileEntry.id}
                        className="overflow-hidden rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]"
                      >
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt={fileEntry.name}
                            className="h-32 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-32 items-center justify-center text-[var(--ws-text-muted)]">
                            <ImageIcon className="h-6 w-6" />
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 p-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[var(--ws-text)]">
                              {fileEntry.name}
                            </p>
                            <p className="text-[11px] text-[var(--ws-text-muted)]">
                              {formatFileSize(fileEntry.size)}
                            </p>
                          </div>
                          {!isReadOnly ? (
                            <button
                              type="button"
                              aria-label={`Remove ${fileEntry.name}`}
                              onClick={() =>
                                setPhysicalPhotos((prev) => prev.filter((p) => p.id !== fileEntry.id))
                              }
                              className="rounded p-1 text-[var(--ws-danger-text)] hover:bg-[var(--ws-danger-bg)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            ) : null}
          </section>

          {/* Final Single Submit Action */}
          {!isApproved ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ws-border)] pt-5">
              <p className="text-xs text-[var(--ws-text-muted)]">
                {isLockedSubmitted
                  ? t(
                      'verif.awaitingReviewHint',
                      'Application submitted and currently awaiting Administrator review.'
                    )
                  : t(
                      'verif.allThreeReviewedHint',
                      'All three verification sections will be reviewed together.'
                    )}
              </p>

              <Button
                type="submit"
                variant="primary"
                isLoading={isSubmitting}
                disabled={isLockedSubmitted}
              >
                {isResubmittable
                  ? t('verif.resubmitApplicationBtn', 'Resubmit for Verification')
                  : t('verif.submitApplicationBtn', 'Submit for Verification')}
              </Button>
            </div>
          ) : null}
        </Card>
      </form>
    </div>
  );
}
