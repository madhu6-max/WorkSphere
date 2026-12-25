import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, History, Info, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  VERIFICATION_STATUSES,
  adminUpdateVerificationDecision,
  fetchAdminVerificationDocumentUrl,
  fetchAdminVerificationHistory,
  fetchAdminVerifications,
  runAdminVerificationAiInspect,
} from '../services/adminService';
import { mapVerificationRecordToSimpleStatus } from '../../verification/utils/contextualVerification';
import {
  PROTOTYPE_VERIFICATION_STATUS,
  adminReviewPrototypeVerification,
  resolvePrototypeFilePreviewUrl,
} from '../../profile-settings/services/prototypeStore';
import { formatDate, formatEnumLabel, paginateItems } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { Select } from '../../../shared/components/common/Select';
import { AdminPagination } from './AdminPagination';

const STATUS_BADGE = {
  VERIFIED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  EXPIRED: 'neutral',
};

const LEVEL_LABEL_MAP = {
  COMBINED_RECRUITER_VERIFICATION: 'Recruiter Verification Application',
  RECRUITER_LEVEL_1_IDENTITY: 'Identity Verification',
  RECRUITER_LEVEL_2_COMPANY: 'Company Verification',
  RECRUITER_LEVEL_3_PHYSICAL: 'Physical Business Verification',
};

function formatProtoStatusLabel(status) {
  switch (status) {
    case 'APPROVED':
      return 'Recruiter Verified';
    case 'SUBMITTED':
      return 'Submitted';
    case 'UNDER_REVIEW':
      return 'Under Review';
    case 'CHANGES_REQUESTED':
      return 'Changes Requested';
    case 'REJECTED':
      return 'Rejected';
    default:
      return 'Not Submitted';
  }
}

function getLevelEvidenceList(record) {
  if (!record) return [];
  if (Array.isArray(record.evidence_files) && record.evidence_files.length > 0) {
    return record.evidence_files;
  }
  if (record.document_path) {
    return [
      {
        path: record.document_path,
        name: record.document_name || 'Private Verification Document',
        mime_type: record.document_mime_type || 'Private Storage object',
        size: record.document_size || null,
      },
    ];
  }
  return [];
}

/**
 * Verification Management section backed by `public.verification_records`.
 * Uses server-side authorization when active, prevents self-approval, requires
 * rejection reasons, and never fakes verification documents or external checks.
 */
export function AdminVerificationsSection({ canModerate = false, currentUserId = null }) {
  const { t, language } = useLanguage();
  const [records, setRecords] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [pendingDecision, setPendingDecision] = useState(null); // 'VERIFIED' | 'REJECTED' | null
  const [decisionError, setDecisionError] = useState('');
  const [decisionSuccess, setDecisionSuccess] = useState('');
  const [isSavingDecision, setIsSavingDecision] = useState(false);
  const [openingDocPath, setOpeningDocPath] = useState('');
  const [aiAdvisory, setAiAdvisory] = useState(null);
  const [isRunningAi, setIsRunningAi] = useState(false);
  const [historyData, setHistoryData] = useState(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const fetchCombinedVerifications = useCallback(async () => {
    return fetchAdminVerifications();
  }, []);

  const reloadVerifications = useCallback(async () => {
    const combined = await fetchCombinedVerifications();
    setRecords(combined);
  }, [fetchCombinedVerifications]);

  useEffect(() => {
    let active = true;

    fetchCombinedVerifications()
      .then((combined) => {
        if (!active) return;
        setRecords(combined);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || t('admin.verifLoadErr', 'Unable to load verification records.'));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [t, fetchCombinedVerifications]);

  const executeDecision = async (nextStatus) => {
    if (!selectedRecord) return;
    setDecisionError('');
    setDecisionSuccess('');

    if (selectedRecord.is_prototype) {
      const mappedProtoStatus =
        nextStatus === 'VERIFIED' || nextStatus === 'APPROVED'
          ? PROTOTYPE_VERIFICATION_STATUS.APPROVED
          : nextStatus === 'UNDER_REVIEW'
            ? PROTOTYPE_VERIFICATION_STATUS.UNDER_REVIEW
            : nextStatus === 'CHANGES_REQUESTED'
              ? PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED
              : PROTOTYPE_VERIFICATION_STATUS.REJECTED;

      if (
        (mappedProtoStatus === PROTOTYPE_VERIFICATION_STATUS.REJECTED ||
          mappedProtoStatus === PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED) &&
        !decisionNotes.trim()
      ) {
        setDecisionError(
          mappedProtoStatus === PROTOTYPE_VERIFICATION_STATUS.REJECTED
            ? 'Please enter a mandatory rejection reason.'
            : 'Please describe the requested corrections or missing documents.'
        );
        return;
      }

      setIsSavingDecision(true);
      try {
        const updatedRecord = adminReviewPrototypeVerification({
          userId: selectedRecord.user_id,
          nextStatus: mappedProtoStatus,
          notes: decisionNotes,
          adminId: currentUserId || 'admin',
        });
        await reloadVerifications();
        setPendingDecision(null);
        setSelectedRecord((prev) =>
          prev
            ? {
                ...prev,
                prototype_status: mappedProtoStatus,
                verification_status:
                  mappedProtoStatus === 'APPROVED'
                    ? 'VERIFIED'
                    : mappedProtoStatus === 'REJECTED'
                      ? 'REJECTED'
                      : 'PENDING',
                notes: decisionNotes,
                history: updatedRecord?.history || prev.history || [],
              }
            : null
        );
        setDecisionSuccess(
          mappedProtoStatus === 'APPROVED'
            ? 'Approved — recruiter is now marked Recruiter Verified.'
            : `Application marked ${formatProtoStatusLabel(mappedProtoStatus)}.`
        );
      } catch (err) {
        setDecisionError(err?.message || 'Unable to update verification application.');
      } finally {
        setIsSavingDecision(false);
      }
      return;
    }

    if ((nextStatus === 'REJECTED' || nextStatus === 'CHANGES_REQUESTED') && !decisionNotes.trim()) {
      setDecisionError(
        nextStatus === 'CHANGES_REQUESTED'
          ? 'Please enter clear instructions describing what corrections are needed.'
          : t('admin.verifRejectReasonRequired', 'A rejection reason (notes) is required when rejecting verification.')
      );
      return;
    }

    setIsSavingDecision(true);
    try {
      await adminUpdateVerificationDecision({
        verificationId: selectedRecord.id,
        verificationStatus: nextStatus,
        action: nextStatus === 'CHANGES_REQUESTED' ? 'REQUEST_CORRECTIONS' : undefined,
        notes: decisionNotes,
      });
      await reloadVerifications();
      setPendingDecision(null);
      setDecisionSuccess(
        nextStatus === 'VERIFIED'
          ? t('admin.verifApprovedSuccess', 'Verification approved and synced.')
          : nextStatus === 'CHANGES_REQUESTED'
            ? 'Corrections requested. The applicant can review your instructions and resubmit.'
            : t('admin.verifRejectedSuccess', 'Verification rejected and logged.')
      );
    } catch (err) {
      setDecisionError(err?.message || t('admin.verifDecisionErr', 'Unable to save verification decision.'));
    } finally {
      setIsSavingDecision(false);
    }
  };

  const handleOpenInspect = async (rec) => {
    setDecisionError('');
    setDecisionSuccess('');
    setPendingDecision(null);
    setAiAdvisory(null);
    setHistoryData(null);
    setDecisionNotes(rec.notes || '');
    setSelectedRecord(rec);

    if (!rec.is_prototype && rec.id) {
      setIsLoadingHistory(true);
      fetchAdminVerificationHistory(rec.id)
        .then((hist) => setHistoryData(hist))
        .catch(() => setHistoryData(null))
        .finally(() => setIsLoadingHistory(false));
    }
  };

  const handleRunAdvisoryAi = async () => {
    if (!selectedRecord?.id || selectedRecord.is_prototype) return;
    setDecisionError('');
    setIsRunningAi(true);
    try {
      const result = await runAdminVerificationAiInspect(selectedRecord.id);
      setAiAdvisory(result);
    } catch (err) {
      setDecisionError(err?.message || 'Unable to run advisory document check.');
    } finally {
      setIsRunningAi(false);
    }
  };

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter !== 'ALL' && r.verification_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (r.verification_type || '').toLowerCase().includes(q) ||
        (r.applicant_name || '').toLowerCase().includes(q) ||
        (r.business_name || '').toLowerCase().includes(q) ||
        (r.user_id || '').toLowerCase().includes(q) ||
        (r.notes || '').toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, searchQuery]);

  const { safePage, pagedItems: pagedRecords } = paginateItems(
    filteredRecords,
    page,
    10
  );

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingVerifs', 'Loading verification records...')} />;
  }

  if (error) {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{error}</p>
      </div>
    );
  }

  const isOwnRecord = selectedRecord?.user_id === currentUserId;

  return (
    <div className="space-y-5">
      <div
        className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
          canModerate
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          {canModerate
            ? t(
                'admin.verifsBackendActiveNotice',
                'Authorized verification review is active with private verification-documents evidence storage. Automated Aadhaar/PAN/biometric KYC APIs remain MOCK / SIMULATED; Admin approval records platform review only.'
              )
            : t(
                'admin.verifsRlsNotice',
                'public.verification_records allows SELECT only for user_id = auth.uid(). Approve/Reject moderation actions require SUPABASE_SERVICE_ROLE_KEY on the Express backend.'
              )}
        </p>
      </div>

      <Card padding="sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <SearchBar
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearchQuery('');
              setPage(1);
            }}
            placeholder={t('admin.searchVerifsPlaceholder', 'Search by applicant, business, type, user ID, or notes...')}
            ariaLabel={t('admin.searchVerifsAria', 'Search verification records')}
          />
          <Select
            name="verificationStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allVerifStatuses', 'All verification statuses') },
              ...VERIFICATION_STATUSES.map((s) => ({
                value: s,
                label: formatEnumLabel(s, t),
              })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {filteredRecords.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={t('admin.noVerifsMatched', 'No verification records found')}
          description={t(
            'admin.noVerifsMatchedDesc',
            'Submitted verification requests matching your filters appear here.'
          )}
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3">{t('admin.colApplicant', 'Applicant')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colType', 'Type')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colStatus', 'Status')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colSubmitted', 'Submitted')}</th>
                  <th scope="col" className="px-4 py-3 text-end">{t('admin.colDetails', 'Details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRecords.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {rec.applicant_name || rec.business_name || rec.user_id}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {[rec.business_name, rec.recruiter_type].filter(Boolean).join(' · ') || rec.user_id}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>
                          {LEVEL_LABEL_MAP[rec.verification_type] ||
                            formatEnumLabel(rec.verification_type, t)}
                        </span>
                        {rec.verification_level ? (
                          <Badge variant="primary">L{rec.verification_level}</Badge>
                        ) : null}
                        {(rec.submission_count || 1) > 1 ? (
                          <Badge variant="neutral">
                            {t('admin.resubmissionBadge', 'Resubmitted')} ({rec.submission_count})
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={STATUS_BADGE[rec.verification_status] || 'neutral'}>
                          {rec.prototype_status
                            ? formatProtoStatusLabel(rec.prototype_status)
                            : formatEnumLabel(rec.verification_status, t)}
                        </Badge>
                        {rec.is_prototype ? (
                          <Badge variant="neutral">{t('residualUi.prototypeBadge', 'Prototype')}</Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {formatDate(rec.created_at, language)}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Eye}
                        onClick={() => handleOpenInspect(rec)}
                      >
                        {t('admin.inspectBtn', 'Inspect')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={safePage}
            totalItems={filteredRecords.length}
            pageSize={10}
            onPageChange={setPage}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        title={t('admin.verifDetailTitle', 'Verification Record Detail')}
        maxWidth="max-w-lg"
      >
        {selectedRecord ? (
          <div className="space-y-3 text-xs text-slate-700">
            <dl className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{t('admin.colApplicant', 'Applicant')}</dt>
                <dd className="font-semibold text-slate-900">
                  {selectedRecord.applicant_name || selectedRecord.user_id}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.colType', 'Type')}</dt>
                <dd className="font-semibold text-slate-900">
                  {LEVEL_LABEL_MAP[selectedRecord.verification_type] ||
                    formatEnumLabel(selectedRecord.verification_type, t)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.colStatus', 'Status')}</dt>
                <dd>
                  <Badge variant={STATUS_BADGE[selectedRecord.verification_status] || 'neutral'}>
                    {formatEnumLabel(selectedRecord.verification_status, t)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.colSubmitted', 'Submitted')}</dt>
                <dd>{formatDate(selectedRecord.created_at, language) || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.verifiedAtLabel', 'Reviewed / Verified At')}</dt>
                <dd>
                  {formatDate(selectedRecord.reviewed_at || selectedRecord.verified_at, language) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.expiresAtLabel', 'Expires / Re-verify At')}</dt>
                <dd>
                  {formatDate(selectedRecord.reverification_due_at || selectedRecord.expires_at, language) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.businessOrgLabel', 'Business / Org')}</dt>
                <dd>{selectedRecord.business_name || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.submissionsCountLabel', 'Review History Count')}</dt>
                <dd>{selectedRecord.submission_count || 1}</dd>
              </div>
            </dl>

            {selectedRecord.is_prototype ? (
              <div className="space-y-3 rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
                <div>
                  <p className="font-semibold text-[var(--ws-text)]">1. Identity Verification</p>
                  <p className="text-[11px] text-[var(--ws-text-muted)]">
                    Name as on ID: <strong className="text-[var(--ws-text)]">{selectedRecord.identity?.fullNameAsPerId || '—'}</strong>
                  </p>
                </div>
                <div className="border-t border-[var(--ws-border)] pt-2">
                  <p className="font-semibold text-[var(--ws-text)]">{t('verif.sec2CompanyTitle', '2. Company Verification')}</p>
                  <dl className="mt-1 grid gap-1 text-[11px] sm:grid-cols-2">
                    <div>
                      <span className="text-[var(--ws-text-muted)]">{t('adminPanel.companyPrefix', 'Company:')}</span>{' '}
                      <strong className="text-[var(--ws-text)]">{selectedRecord.company?.companyName || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-[var(--ws-text-muted)]">{t('adminPanel.regPrefix', 'Registration:')}</span>{' '}
                      <strong className="text-[var(--ws-text)]">{selectedRecord.company?.registrationNumber || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-[var(--ws-text-muted)]">{t('adminPanel.websitePrefix', 'Website:')}</span>{' '}
                      <span>{selectedRecord.company?.officialWebsite || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[var(--ws-text-muted)]">{t('adminPanel.emailPrefix', 'Email:')}</span>{' '}
                      <span>{selectedRecord.company?.officialCompanyEmail || '—'}</span>
                    </div>
                  </dl>
                </div>
                <div className="border-t border-[var(--ws-border)] pt-2">
                  <p className="font-semibold text-[var(--ws-text)]">3. Physical Business Verification</p>
                  <p className="text-[11px] text-[var(--ws-text-secondary)]">
                    {[
                      selectedRecord.physical?.businessAddress,
                      selectedRecord.physical?.city,
                      selectedRecord.physical?.stateRegion,
                      selectedRecord.physical?.postalCode,
                    ]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </p>
                </div>
              </div>
            ) : selectedRecord.submission_payload &&
            Object.keys(selectedRecord.submission_payload).length > 0 ? (
              <div className="rounded border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                <p className="font-semibold text-slate-800">
                  {t('admin.levelEvidenceDetails', 'Structured Level Submission Details')}
                </p>
                <dl className="grid gap-1.5 sm:grid-cols-2">
                  {Object.entries(selectedRecord.submission_payload).filter(([k])=>k!=='manifest').map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-[11px] text-slate-500">{k}</dt>
                      <dd className="break-words font-medium text-slate-800">
                        {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v ?? '—')}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}

            <div>
              <p className="font-semibold text-slate-700">{t('admin.notesLabel', 'Notes & Declaration')}</p>
              <p className="mt-1 whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-2.5">
                {selectedRecord.notes || t('admin.noNotesRecorded', 'No notes recorded.')}
              </p>
              {selectedRecord.rejection_reason ? (
                <p className="mt-1.5 rounded border border-red-200 bg-red-50 p-2 text-red-800">
                  <strong>{t('verifFlow.rejectionReason', 'Rejection Reason')}:</strong>{' '}
                  {selectedRecord.rejection_reason}
                </p>
              ) : null}
            </div>

            {selectedRecord.is_prototype && Array.isArray(selectedRecord.files) && selectedRecord.files.length > 0 ? (
              <div className="space-y-2 rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-2.5">
                <p className="font-semibold text-[var(--ws-text)]">
                  Submitted Documents &amp; Photographs ({selectedRecord.files.length})
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {selectedRecord.files.map((fileEntry) => {
                    const previewUrl = resolvePrototypeFilePreviewUrl(fileEntry);
                    const isImage = (fileEntry.type || '').startsWith('image/');
                    return (
                      <div
                        key={fileEntry.id}
                        className="overflow-hidden rounded border border-[var(--ws-border)] bg-[var(--ws-surface)] p-2"
                      >
                        {fileEntry.sectionLabel ? (
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ws-accent-text)]">
                            {fileEntry.sectionLabel}
                          </p>
                        ) : null}
                        <p className="truncate text-[11px] font-semibold text-[var(--ws-text)]">
                          {fileEntry.name}
                        </p>
                        {previewUrl ? (
                          isImage ? (
                            <img
                              src={previewUrl}
                              alt={fileEntry.name}
                              className="mt-1.5 h-32 w-full rounded object-cover"
                            />
                          ) : (
                            <iframe
                              title={fileEntry.name}
                              src={previewUrl}
                              className="mt-1.5 h-32 w-full rounded"
                            />
                          )
                        ) : (
                          <p className="mt-1 text-[11px] text-[var(--ws-text-muted)]">
                            File recorded ({Math.round((fileEntry.size || 0) / 1024)} KB)
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : getLevelEvidenceList(selectedRecord).length > 0 ? (
              <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-2.5">
                <p className="font-semibold text-slate-800">
                  {t('admin.attachedEvidenceList', 'Private Evidence Files')} (
                  {getLevelEvidenceList(selectedRecord).length})
                </p>
                {getLevelEvidenceList(selectedRecord).map((file) => (
                  <div
                    key={file.path}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white p-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">{file.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {file.kind ? `${file.kind} · ` : ''}
                        {file.mime_type || 'Private Storage object'}
                        {file.size ? ` · ${Math.round(file.size / 1024)} KB` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={Eye}
                      isLoading={openingDocPath === file.path}
                      disabled={Boolean(openingDocPath)}
                      onClick={async () => {
                        setDecisionError('');
                        setOpeningDocPath(file.path);
                        try {
                          const signedUrl = await fetchAdminVerificationDocumentUrl(
                            selectedRecord,
                            file.path
                          );
                          window.open(signedUrl, '_blank', 'noopener,noreferrer');
                        } catch (err) {
                          setDecisionError(
                            err?.message || 'Unable to generate 60-second signed review URL.'
                          );
                        } finally {
                          setOpeningDocPath('');
                        }
                      }}
                    >
                      {t('admin.previewDocBtn', 'Preview (60s)')}
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
                {selectedRecord.has_private_document_bucket
                  ? t('admin.verifNoDocAttached', 'No private verification document was attached to this request.')
                  : t(
                      'admin.verifDocumentGapNote',
                      'Private verification-document storage requires Migration 020/022 and server configuration; no public document URLs or automated background checks are generated.'
                    )}
              </div>
            )}

            {decisionError ? (
              <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                {decisionError}
              </p>
            ) : null}
            {decisionSuccess ? (
              <p role="status" className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                {decisionSuccess}
              </p>
            ) : null}

            {selectedRecord.verification_type === 'RECRUITER_LEVEL_1_IDENTITY' ||
            selectedRecord.submission_payload?.providerMode === 'MOCK_SIMULATED' ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <p className="font-semibold">
                  {t(
                    'admin.level1SimulatedWarningTitle',
                    'MOCK / SIMULATED Level 1 Provider Notice'
                  )}
                </p>
                <p className="mt-0.5">
                  {t(
                    'admin.level1SimulatedWarningBody',
                    'External UIDAI Aadhaar, PAN, and biometric liveness providers are not integrated yet. Approving this record records platform administrator identity-match review ONLY and does not represent live government e-KYC verification.'
                  )}
                </p>
              </div>
            ) : null}

            {selectedRecord.is_prototype && Array.isArray(selectedRecord.history) && selectedRecord.history.length > 0 ? (
              <div className="space-y-1.5 rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-2.5">
                <p className="font-semibold text-[var(--ws-text)]">Review History ({selectedRecord.history.length})</p>
                <ul className="space-y-1 text-[11px]">
                  {selectedRecord.history.map((h) => (
                    <li key={h.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--ws-border)] pb-1 last:border-b-0 last:pb-0">
                      <span>
                        <strong>{formatProtoStatusLabel(h.status)}:</strong> {h.notes}
                      </span>
                      <span className="text-[var(--ws-text-muted)]">{formatDate(h.timestamp, language)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Advisory AI Inspection & Review History for Live Database Records */}
            {!selectedRecord.is_prototype ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-2.5">
                  <div>
                    <p className="font-semibold text-[var(--ws-text)]">{t('adminPanel.advisoryAiCheck', 'Advisory Document Check (AI)')}</p>
                    <p className="text-[11px] text-[var(--ws-text-muted)]">
                      Advisory only — does not prove official authenticity and never auto-approves.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={Sparkles}
                    isLoading={isRunningAi}
                    disabled={isRunningAi}
                    onClick={handleRunAdvisoryAi}
                  >
                    Run Advisory Check
                  </Button>
                </div>

                {aiAdvisory ? (
                  <div className="space-y-1.5 rounded border border-[var(--ws-border)] bg-[var(--ws-surface)] p-2.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--ws-text)]">
                        Advisory Result ({aiAdvisory.source})
                      </span>
                      <Badge variant={aiAdvisory.manualReviewRecommended ? 'warning' : 'success'}>
                        {aiAdvisory.manualReviewRecommended ? 'Manual checks flagged' : 'No automated flags'}
                      </Badge>
                    </div>
                    {aiAdvisory.summary ? (
                      <p className="text-[var(--ws-text-secondary)]">{aiAdvisory.summary}</p>
                    ) : null}
                    {aiAdvisory.manualReviewReasons?.length > 0 ? (
                      <ul className="list-disc space-y-0.5 ps-4 text-[var(--ws-warning-text)]">
                        {aiAdvisory.manualReviewReasons.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}

                {isLoadingHistory ? (
                  <p className="text-[11px] text-[var(--ws-text-muted)]">{t('adminPanel.loadingHistory', 'Loading review history...')}</p>
                ) : historyData?.submissions?.length > 0 ? (
                  <div className="space-y-1.5 rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-2.5">
                    <p className="flex items-center gap-1.5 font-semibold text-[var(--ws-text)]">
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      Submission &amp; Review History ({historyData.submissions.length})
                    </p>
                    <ul className="space-y-1 text-[11px]">
                      {historyData.submissions.map((sub) => (
                        <li key={sub.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--ws-border)] pb-1 last:border-b-0 last:pb-0">
                          <span>
                            <strong>{mapVerificationRecordToSimpleStatus(sub, undefined, t).label}:</strong>{' '}
                            {sub.admin_notes || sub.rejection_reason || sub.notes || 'Submitted'}
                          </span>
                          <span className="text-[var(--ws-text-muted)]">
                            {formatDate(sub.reviewed_at || sub.created_at, language)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}

            {selectedRecord.is_prototype ? (
              <div className="space-y-3 border-t border-[var(--ws-border)] pt-3">
                <textarea
                  rows={2}
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder={t('adminPanel.reviewerNotesPlaceholder', 'Reviewer notes (required when rejecting or requesting corrections)...')}
                  className="block w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-2 text-xs text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSavingDecision}
                    onClick={() => executeDecision('UNDER_REVIEW')}
                  >
                    Under Review
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isSavingDecision}
                    onClick={() => executeDecision('VERIFIED')}
                  >
                    Approve Verification
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSavingDecision}
                    onClick={() => executeDecision('CHANGES_REQUESTED')}
                  >
                    Request Corrections
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={isSavingDecision}
                    onClick={() => executeDecision('REJECTED')}
                  >
                    Reject Application
                  </Button>
                </div>
              </div>
            ) : canModerate && !isOwnRecord ? (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <textarea
                  rows={2}
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder={t(
                    'admin.verifNotesPlaceholder',
                    'Reviewer notes (required when rejecting verification)...'
                  )}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                />

                {pendingDecision ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <p className="font-semibold text-amber-900">
                      {pendingDecision === 'VERIFIED'
                        ? t('admin.confirmApproveVerif', 'Confirm approving this verification record?')
                        : pendingDecision === 'CHANGES_REQUESTED'
                          ? 'Confirm requesting corrections from the applicant?'
                          : t('admin.confirmRejectVerif', 'Confirm rejecting this verification record?')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant={pendingDecision === 'VERIFIED' ? 'primary' : pendingDecision === 'CHANGES_REQUESTED' ? 'outline' : 'danger'}
                        size="sm"
                        disabled={isSavingDecision}
                        onClick={() => executeDecision(pendingDecision)}
                      >
                        {isSavingDecision
                          ? t('buttons.saving', 'Saving...')
                          : t('buttons.confirm', 'Confirm')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSavingDecision}
                        onClick={() => setPendingDecision(null)}
                      >
                        {t('buttons.cancel', 'Cancel')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setDecisionError('');
                        setPendingDecision('VERIFIED');
                      }}
                    >
                      {t('admin.approveVerifBtn', 'Approve Verification')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={RefreshCw}
                      onClick={() => {
                        if (!decisionNotes.trim()) {
                          setDecisionError('Enter correction instructions before requesting changes.');
                          return;
                        }
                        setDecisionError('');
                        setPendingDecision('CHANGES_REQUESTED');
                      }}
                    >
                      Request Corrections
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        if (!decisionNotes.trim()) {
                          setDecisionError(
                            t(
                              'admin.verifRejectReasonRequired',
                              'A rejection reason (notes) is required when rejecting verification.'
                            )
                          );
                          return;
                        }
                        setDecisionError('');
                        setPendingDecision('REJECTED');
                      }}
                    >
                      {t('admin.rejectVerifBtn', 'Reject Verification')}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                {isOwnRecord
                  ? t('admin.selfVerifBlocked', 'Administrators cannot approve or reject their own verification record.')
                  : t(
                      'admin.verifRequiresServiceKey',
                      'Approve / Reject actions require SUPABASE_SERVICE_ROLE_KEY configured on the Express backend.'
                    )}
              </p>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
