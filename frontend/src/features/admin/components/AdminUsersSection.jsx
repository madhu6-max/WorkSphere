import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Info, Users } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  adminUpdateUserAccountStatus,
  fetchAdminUserDetail,
  fetchAdminUsersDirectory,
} from '../services/adminService';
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

const PAGE_SIZE = 10;

/**
 * Admin User Management view supporting name/email/ID search, role & status filters,
 * profile/worker/recruiter detail inspection, and server-side suspend/reactivate with
 * confirmation and audit logging. Never exposes passwords or tokens.
 */
export function AdminUsersSection({ canModerate = false, currentUserId = null }) {
  const { t, language } = useLanguage();
  const [data, setData] = useState({
    scope: 'RLS_SCOPED',
    authStatusSupported: false,
    users: [],
    reviews: [],
    blocks: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [selectedUser, setSelectedUser] = useState(null);
  const [userDetail, setUserDetail] = useState(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const [statusReason, setStatusReason] = useState('');
  const [confirmAction, setConfirmAction] = useState(null); // 'SUSPEND' | 'REACTIVATE' | null
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const reloadUsers = useCallback(async () => {
    const res = await fetchAdminUsersDirectory();
    setData(res);
    return res;
  }, []);

  useEffect(() => {
    let active = true;

    fetchAdminUsersDirectory()
      .then((res) => {
        if (!active) return;
        setData(res);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || t('admin.usersLoadErr', 'Unable to load user directory.'));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [t]);

  const openUserModal = async (usr) => {
    setSelectedUser(usr);
    setUserDetail(null);
    setIsLoadingDetail(true);
    setStatusReason('');
    setConfirmAction(null);
    setActionError('');
    setActionSuccess('');
    try {
      const detail = await fetchAdminUserDetail(usr.id);
      setUserDetail(detail);
    } catch (err) {
      setActionError(err?.message || t('admin.userDetailErr', 'Unable to load extended user details.'));
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const executeStatusChange = async (action) => {
    if (!selectedUser) return;
    setActionError('');
    setActionSuccess('');
    if (!statusReason.trim() || statusReason.trim().length < 5) {
      setActionError(
        t('admin.actionReasonRequired', 'Please enter an administrative reason (minimum 5 characters).')
      );
      return;
    }

    setIsUpdatingStatus(true);
    try {
      await adminUpdateUserAccountStatus({
        userId: selectedUser.id,
        action,
        reason: statusReason.trim(),
      });
      const updatedDir = await reloadUsers();
      const updatedUser = (updatedDir.users || []).find((u) => u.id === selectedUser.id);
      if (updatedUser) setSelectedUser(updatedUser);
      const updatedDetail = await fetchAdminUserDetail(selectedUser.id);
      setUserDetail(updatedDetail);
      setConfirmAction(null);
      setStatusReason('');
      setActionSuccess(
        action === 'SUSPEND'
          ? t('admin.userSuspendedSuccess', 'Account suspended and audit log recorded.')
          : t('admin.userReactivatedSuccess', 'Account reactivated and audit log recorded.')
      );
    } catch (err) {
      setActionError(err?.message || t('admin.userStatusUpdateErr', 'Unable to update account status.'));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data.users || []).filter((u) => {
      if (roleFilter !== 'ALL' && !(u.roles || []).includes(roleFilter)) return false;
      if (statusFilter === 'ACTIVE' && u.is_suspended) return false;
      if (statusFilter === 'SUSPENDED' && !u.is_suspended) return false;
      if (!q) return true;
      return (
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.id || '').toLowerCase().includes(q) ||
        (u.country_code || '').toLowerCase().includes(q)
      );
    });
  }, [data.users, roleFilter, statusFilter, searchQuery]);

  const { safePage, pagedItems: pagedUsers } = paginateItems(
    filteredUsers,
    page,
    PAGE_SIZE
  );

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingUsers', 'Loading user directory...')} />;
  }

  if (error) {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{error}</p>
      </div>
    );
  }

  const isPlatformWide = data.scope === 'PLATFORM_WIDE';
  const targetIsAdmin = (selectedUser?.roles || []).includes('ADMIN');
  const targetIsSelf = selectedUser?.id === currentUserId;
  const targetSuspended = Boolean(
    userDetail?.profile?.is_suspended ?? selectedUser?.is_suspended
  );

  return (
    <div className="space-y-5">
      <div
        className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
          isPlatformWide
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          {isPlatformWide
            ? t(
                'admin.usersPlatformNotice',
                'Platform-wide Admin user directory active. Sensitive credentials, passwords, and tokens are never returned.'
              )
            : t(
                'admin.usersRlsNotice',
                'Client RLS restricts profiles and user_roles to your own UID. Platform directory browsing and account suspension require SUPABASE_SERVICE_ROLE_KEY on the Express backend.'
              )}
        </p>
      </div>

      <Card padding="sm">
        <div className="grid gap-3 md:grid-cols-3">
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
            placeholder={t('admin.searchUsersPlaceholder', 'Search by name, email, user ID, or country...')}
            ariaLabel={t('admin.searchUsersAria', 'Search users')}
          />
          <Select
            name="adminUserRoleFilter"
            value={roleFilter}
            options={[
              { value: 'ALL', label: t('admin.allRolesOption', 'All roles ({count})', { count: data.users.length }) },
              { value: 'JOB_SEEKER', label: t('admin.roleJobSeekers', 'Job Seekers') },
              { value: 'RECRUITER', label: t('admin.roleRecruiters', 'Recruiters') },
              { value: 'ADMIN', label: t('admin.roleAdmins', 'Admins') },
            ]}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
          />
          <Select
            name="adminUserStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allAccountStatuses', 'All account statuses') },
              { value: 'ACTIVE', label: t('admin.statusActive', 'Active') },
              { value: 'SUSPENDED', label: t('admin.statusSuspended', 'Suspended') },
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {filteredUsers.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t('admin.noUsersMatched', 'No matching user records found')}
          description={t(
            'admin.noUsersMatchedDesc',
            'Adjust search keywords or role/status filters to view matching users.'
          )}
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3">{t('admin.colUser', 'User')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colRoles', 'Roles')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colStatus', 'Account')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colCountryLang', 'Country / Lang')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colOnboarding', 'Onboarding')}</th>
                  <th scope="col" className="px-4 py-3 text-end">{t('admin.colDetails', 'Details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedUsers.map((usr) => (
                  <tr key={usr.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {usr.full_name || t('admin.unnamedUser', 'Unnamed User')}
                      </p>
                      {usr.email ? (
                        <p className="text-[11px] text-slate-600">{usr.email}</p>
                      ) : null}
                      <p className="font-mono text-[11px] text-slate-400">{usr.id}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {usr.roles.length > 0 ? (
                          usr.roles.map((r) => (
                            <Badge key={r} variant={r === 'ADMIN' ? 'navy' : 'neutral'}>
                              {formatEnumLabel(r, t)}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-slate-400">{t('common.none', 'None')}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {usr.is_suspended ? (
                        <Badge variant="danger">{t('admin.statusSuspended', 'Suspended')}</Badge>
                      ) : (
                        <Badge variant="success">{t('admin.statusActive', 'Active')}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {[usr.country_code, usr.preferred_language].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3">
                      {usr.onboarding_completed_at ? (
                        <Badge variant="success">{t('admin.onboardingComplete', 'Complete')}</Badge>
                      ) : (
                        <Badge variant="warning">{t('admin.onboardingPending', 'Pending')}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Eye}
                        onClick={() => openUserModal(usr)}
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
            totalItems={filteredUsers.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* User Detail & Account Control Modal */}
      <Modal
        isOpen={Boolean(selectedUser)}
        onClose={() => setSelectedUser(null)}
        title={selectedUser?.full_name || t('admin.userDetailTitle', 'User Account Details')}
        description={selectedUser ? `ID: ${selectedUser.id}` : undefined}
        maxWidth="max-w-xl"
      >
        {selectedUser ? (
          <div className="space-y-4 text-xs text-slate-700">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{t('admin.fullNameLabel', 'Full Name')}</dt>
                <dd className="font-semibold text-slate-900">
                  {selectedUser.full_name || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('auth.emailLabel', 'Email')}</dt>
                <dd>{userDetail?.profile?.email || selectedUser.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.countryCodeLabel', 'Country Code')}</dt>
                <dd>{selectedUser.country_code || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.preferredLangLabel', 'Preferred Language')}</dt>
                <dd>{selectedUser.preferred_language || 'en'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.createdLabel', 'Created')}</dt>
                <dd>{formatDate(selectedUser.created_at, language) || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.colStatus', 'Account')}</dt>
                <dd>
                  <Badge variant={targetSuspended ? 'danger' : 'success'}>
                    {targetSuspended
                      ? t('admin.statusSuspended', 'Suspended')
                      : t('admin.statusActive', 'Active')}
                  </Badge>
                </dd>
              </div>
            </dl>

            {isLoadingDetail ? (
              <LoadingState label={t('admin.loadingUserDetail', 'Loading profile & activity...')} />
            ) : userDetail ? (
              <div className="space-y-3">
                {userDetail.workerProfile ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                    <p className="font-semibold text-[#0F2942]">
                      {t('admin.workerSummaryHeading', 'Worker Profile Summary')}
                    </p>
                    <p>
                      {t('profile.cityLabel', 'Preferred city')}: {userDetail.workerProfile.preferred_city || '—'} ·{' '}
                      {t('admin.experienceLabel', 'Experience')}: {userDetail.workerProfile.experience_years ?? 0}{' '}
                      {t('admin.yearsUnit', 'yrs')} ·{' '}
                      {formatEnumLabel(userDetail.workerProfile.availability_status, t)}
                    </p>
                  </div>
                ) : null}

                {userDetail.recruiterProfile ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                    <p className="font-semibold text-[#0F2942]">
                      {t('admin.recruiterSummaryHeading', 'Recruiter Profile Summary')}
                    </p>
                    <p>
                      {formatEnumLabel(userDetail.recruiterProfile.recruiter_type, t)} ·{' '}
                      {userDetail.recruiterProfile.business_name || '—'} ·{' '}
                      <Badge variant={userDetail.recruiterProfile.verification_status === 'VERIFIED' ? 'success' : 'neutral'}>
                        {formatEnumLabel(userDetail.recruiterProfile.verification_status, t)}
                      </Badge>
                    </p>
                  </div>
                ) : null}

                {userDetail.activitySummary ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="font-semibold text-[#0F2942]">
                      {t('admin.activitySummaryHeading', 'Account Activity Summary')}
                    </p>
                    <p className="mt-1 text-slate-600">
                      {t('admin.activityJobs', 'Jobs posted')}: <strong>{userDetail.activitySummary.jobsPostedCount}</strong> ·{' '}
                      {t('admin.activityApps', 'Applications')}: <strong>{userDetail.activitySummary.applicationsSubmittedCount}</strong> ·{' '}
                      {t('admin.activityReportsFiled', 'Reports filed')}: <strong>{userDetail.activitySummary.reportsFiledCount}</strong> ·{' '}
                      {t('admin.activityReportsAgainst', 'Reports received')}: <strong>{userDetail.activitySummary.reportsReceivedCount}</strong>
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {actionError ? (
              <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                {actionError}
              </p>
            ) : null}
            {actionSuccess ? (
              <p role="status" className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                {actionSuccess}
              </p>
            ) : null}

            {/* Account Status Moderation */}
            <div className="space-y-2.5 border-t border-slate-200 pt-3">
              {canModerate && !targetIsAdmin && !targetIsSelf ? (
                <>
                  <textarea
                    rows={2}
                    value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)}
                    placeholder={t(
                      'admin.userStatusReasonPlaceholder',
                      'Required moderation reason (min 5 chars, logged to audit_logs)...'
                    )}
                    className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                  />

                  {confirmAction ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                      <p className="font-semibold text-amber-900">
                        {confirmAction === 'SUSPEND'
                          ? t('admin.confirmSuspendPrompt', 'Confirm suspending this account?')
                          : t('admin.confirmReactivatePrompt', 'Confirm reactivating this account?')}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant={confirmAction === 'SUSPEND' ? 'danger' : 'primary'}
                          size="sm"
                          disabled={isUpdatingStatus}
                          onClick={() => executeStatusChange(confirmAction)}
                        >
                          {isUpdatingStatus
                            ? t('buttons.saving', 'Saving...')
                            : t('buttons.confirm', 'Confirm')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isUpdatingStatus}
                          onClick={() => setConfirmAction(null)}
                        >
                          {t('buttons.cancel', 'Cancel')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {!targetSuspended ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            if (!statusReason.trim() || statusReason.trim().length < 5) {
                              setActionError(
                                t(
                                  'admin.actionReasonRequired',
                                  'Please enter an administrative reason (minimum 5 characters).'
                                )
                              );
                              return;
                            }
                            setActionError('');
                            setConfirmAction('SUSPEND');
                          }}
                        >
                          {t('admin.suspendAccountBtn', 'Suspend Account')}
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            if (!statusReason.trim() || statusReason.trim().length < 5) {
                              setActionError(
                                t(
                                  'admin.actionReasonRequired',
                                  'Please enter an administrative reason (minimum 5 characters).'
                                )
                              );
                              return;
                            }
                            setActionError('');
                            setConfirmAction('REACTIVATE');
                          }}
                        >
                          {t('admin.reactivateAccountBtn', 'Reactivate Account')}
                        </Button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="rounded border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  {targetIsSelf
                    ? t('admin.selfModerationBlocked', 'Administrators cannot suspend or modify their own account.')
                    : targetIsAdmin
                    ? t('admin.adminTargetProtected', 'Administrator accounts cannot be suspended from this panel.')
                    : t(
                        'admin.userControlRequiresServiceKey',
                        'Account suspension, reactivation, and permanent deletion protection require SUPABASE_SERVICE_ROLE_KEY on the backend.'
                      )}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
