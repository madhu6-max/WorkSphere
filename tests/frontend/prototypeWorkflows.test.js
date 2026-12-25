import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  DEMO_ACCOUNT_PRESETS,
  INTEREST_CATEGORY_PRESETS,
  PROTOTYPE_VERIFICATION_STATUS,
  adminReviewPrototypeVerification,
  calculateAgeFromDob,
  createPrototypeHiringOffer,
  ensureDemoShowcaseVerifications,
  ensurePrototypeUserSeed,
  findOrCreatePrototypeConversation,
  getActiveDemoPersona,
  getActiveDemoPersonaKey,
  getAllPrototypeVerifications,
  getPrototypeApplicationById,
  getPrototypeApplicationsForRecruiter,
  getPrototypeApplicationsForWorker,
  getPrototypeAuditLogs,
  getPrototypeConversations,
  getPrototypeJobs,
  getPrototypeMessages,
  getPrototypeNotifications,
  getPrototypeOnboardingDraft,
  getPrototypeRecruiterVerification,
  getPrototypeResumes,
  getPrototypeSavedJobIds,
  getPrototypeUserAccount,
  markAllPrototypeNotificationsRead,
  markPrototypeConversationMessagesRead,
  resetPrototypeDemoData,
  savePrototypeOnboarding,
  savePrototypeOnboardingDraft,
  schedulePrototypeInterview,
  selectPrototypeWorkspace,
  sendPrototypeMessage,
  setActiveDemoPersonaKey,
  setPrototypeActiveWorkspace,
  submitPrototypeApplication,
  submitPrototypeCombinedVerification,
  togglePrototypeSavedJob,
  updatePrototypeApplicationStatus,
  updatePrototypeInterview,
  updatePrototypeJobStatus,
  upsertPrototypeJob,
} from '../../frontend/src/features/profile-settings/services/prototypeStore.js';

const ROOT = process.cwd();

// Minimal in-memory localStorage polyfill for Node.js test execution
function installMockLocalStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

test('Completely separate Job Seeker, Recruiter, and Admin sidebars have zero mixed links', () => {
  const navSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/shared/layouts/navigation/navigationItems.js'),
    'utf8'
  );
  const sidebarSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/shared/layouts/navigation/Sidebar.jsx'),
    'utf8'
  );

  // Verify exact counts and labels per role list
  assert.match(navSrc, /JOB_SEEKER_NAV_ITEMS/);
  assert.match(navSrc, /RECRUITER_NAV_ITEMS/);
  assert.match(navSrc, /ADMIN_NAV_ITEMS/);

  // Job Seeker items
  for (const label of [
    'Dashboard',
    'Find Jobs',
    'My Applications',
    'Saved Jobs',
    'Messages',
    'Notifications',
    'My Profile',
    'Settings',
  ]) {
    assert.ok(navSrc.includes(`label: '${label}'`), `Missing Job Seeker nav item ${label}`);
  }

  // Recruiter items
  for (const label of [
    'Post a Job',
    'Manage Jobs',
    'Applicants',
    'Company / Recruiter Profile',
    'Verification',
  ]) {
    assert.ok(navSrc.includes(`label: '${label}'`), `Missing Recruiter nav item ${label}`);
  }

  // Admin items
  for (const label of [
    'Admin Dashboard',
    'User Management',
    'Recruiter Verification',
    'Job Management',
    'Reports',
    'Support Requests',
    'Audit Logs',
  ]) {
    assert.ok(navSrc.includes(`label: '${label}'`), `Missing Admin nav item ${label}`);
  }

  // Sidebar renders isolated progressive-disclosure role groups (never mixed) and Admin requires DB isAdmin
  assert.equal(sidebarSrc.includes('SHARED_NAV_ITEMS'), false);
  assert.equal(sidebarSrc.includes('Worker Quick Links'), false);
  assert.equal(sidebarSrc.includes('Recruiter Quick Links'), false);
  assert.match(navSrc, /JOB_SEEKER_NAV_GROUPS/);
  assert.match(navSrc, /RECRUITER_NAV_GROUPS/);
  assert.match(navSrc, /ADMIN_NAV_GROUPS/);
  assert.match(
    sidebarSrc,
    /isAdmin && isAdminMode[\s\S]*ADMIN_NAV_GROUPS[\s\S]*isRecruiterMode[\s\S]*RECRUITER_NAV_GROUPS[\s\S]*JOB_SEEKER_NAV_GROUPS/
  );
  assert.match(sidebarSrc, /aria-expanded=\{isOpen\}/);
});

test('Onboarding persistence, custom skills/interests, and returning-user memory work cleanly without granting ADMIN', () => {
  installMockLocalStorage();
  const userId = 'user-proto-101';

  const saved = savePrototypeOnboarding(userId, {
    fullName: 'Kiran Kumar',
    countryCode: 'IN',
    stateRegion: 'Telangana',
    city: 'Hyderabad',
    preferredLanguage: 'te',
    skills: [{ id: 'custom-1', name: 'Solar Maintenance', custom: true }],
    interests: [{ id: 'cat-tech', name: 'Technology', custom: false }],
    workTypes: ['FULL_TIME', 'CONTRACT'],
    availability: 'AVAILABLE',
    workMode: 'HYBRID',
    enableWorker: true,
    enableRecruiter: true,
    activeWorkspace: 'RECRUITER',
    businessName: 'SunGrid Services',
  });

  assert.equal(saved.onboardingCompleted, true);
  assert.equal(saved.activeWorkspace, 'RECRUITER');
  assert.deepEqual(saved.roles, ['JOB_SEEKER', 'RECRUITER']);
  assert.equal(saved.roles.includes('ADMIN'), false);

  const reloaded = getPrototypeUserAccount(userId);
  assert.equal(reloaded.onboardingCompleted, true);
  assert.equal(reloaded.skills[0].name, 'Solar Maintenance');
  assert.equal(reloaded.basicInfo.preferredLanguage, 'te');

  // Newly onboarded users do not receive fake auto-seeded prototype notifications
  assert.equal(getPrototypeNotifications(userId).length, 0);
  assert.ok(getPrototypeConversations(userId).length >= 1);
});

test('Recruiter job draft/publish/fill and Worker save/apply/interview/message flow persist end-to-end', () => {
  installMockLocalStorage();
  const recruiterId = 'rec-proto-1';
  const workerId = 'wrk-proto-1';

  savePrototypeOnboarding(recruiterId, {
    fullName: 'Recruiter One',
    countryCode: 'IN',
    city: 'Hyderabad',
    enableWorker: false,
    enableRecruiter: true,
    activeWorkspace: 'RECRUITER',
    skills: [{ name: 'Hiring' }],
    interests: [{ name: 'Technology' }],
  });
  savePrototypeOnboarding(workerId, {
    fullName: 'Worker One',
    countryCode: 'IN',
    city: 'Hyderabad',
    enableWorker: true,
    enableRecruiter: false,
    activeWorkspace: 'JOB_SEEKER',
    skills: [{ name: 'React' }],
    interests: [{ name: 'Technology' }],
  });

  // Draft -> Publish -> Visible in published jobs -> Apply -> Schedule Interview -> Mark Filled
  const draft = upsertPrototypeJob(
    recruiterId,
    {
      title: 'React Operations Specialist',
      description: 'Maintain frontend screens and workflows.',
      city: 'Hyderabad',
      countryCode: 'IN',
      vacancies: 2,
      skills: ['React'],
    },
    { isDraft: true, recruiterName: 'Aurora Labs' }
  );
  assert.equal(draft.status, 'DRAFT');

  const published = updatePrototypeJobStatus(draft.id, 'PUBLISHED');
  assert.equal(published.status, 'PUBLISHED');
  assert.ok(getPrototypeJobs({ status: 'PUBLISHED' }).some((j) => j.id === draft.id));

  // Worker saves and applies
  togglePrototypeSavedJob(workerId, draft.id, true);
  assert.ok(getPrototypeSavedJobIds(workerId).includes(draft.id));

  const app = submitPrototypeApplication({
    workerId,
    job: published,
    coverMessage: 'Excited to contribute.',
    resumeName: 'worker_cv.pdf',
  });
  assert.equal(app.status, 'APPLIED');

  const shortlisted = updatePrototypeApplicationStatus(app.id, 'SHORTLISTED', 'Strong React background');
  assert.equal(shortlisted.status, 'SHORTLISTED');

  const interview = schedulePrototypeInterview(app.id, {
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    interviewMode: 'ONLINE',
    meetingLink: 'https://meet.example.com/demo',
  });
  assert.equal(interview.status, 'SCHEDULED');

  const filled = updatePrototypeJobStatus(draft.id, 'FILLED');
  assert.equal(filled.status, 'FILLED');
  assert.equal(filled.filled_vacancies, 2);

  // Worker messaging & notification read sync
  const convs = getPrototypeConversations(workerId);
  const sent = sendPrototypeMessage(convs[0].id, workerId, 'Hello, confirming availability.');
  assert.equal(sent.message_content, 'Hello, confirming availability.');
  assert.ok(getPrototypeMessages(convs[0].id).some((m) => m.id === sent.id));

  markAllPrototypeNotificationsRead(workerId);
  assert.equal(getPrototypeNotifications(workerId).every((n) => n.is_read), true);
});

test('Combined Recruiter Verification supports single submission, 6 statuses, corrections/resubmission with history, and one-click Admin approval', () => {
  installMockLocalStorage();
  const recId = 'rec-verif-1';

  // Submit all three categories together as one application
  const submitted = submitPrototypeCombinedVerification(recId, {
    identity: {
      fullNameAsPerId: 'Test Recruiter',
      mockAadhaarAck: true,
      files: [{ id: 'f1', name: 'sample-id.png', size: 2048, type: 'image/png' }],
    },
    company: {
      companyName: 'Aurora Demo Co',
      registrationNumber: 'REG-999',
      files: [{ id: 'f2', name: 'company-cert.pdf', size: 4096, type: 'application/pdf' }],
    },
    physical: {
      businessAddress: '101 Innovation Road',
      city: 'Hyderabad',
      files: [{ id: 'f3', name: 'office.jpg', size: 3000, type: 'image/jpeg' }],
    },
  });
  assert.equal(submitted.status, PROTOTYPE_VERIFICATION_STATUS.SUBMITTED);
  assert.equal(submitted.history.length, 1);

  const queueList = getAllPrototypeVerifications();
  assert.equal(queueList.length, 1);
  assert.equal(queueList[0].prototype_status, PROTOTYPE_VERIFICATION_STATUS.SUBMITTED);
  assert.equal(queueList[0].files.length, 3);

  // Admin rejects or requests changes without notes -> throws
  assert.throws(() => {
    adminReviewPrototypeVerification({
      userId: recId,
      nextStatus: PROTOTYPE_VERIFICATION_STATUS.REJECTED,
      notes: '   ',
      adminId: 'admin-1',
    });
  }, /rejection reason/i);

  assert.throws(() => {
    adminReviewPrototypeVerification({
      userId: recId,
      nextStatus: PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED,
      notes: '',
      adminId: 'admin-1',
    });
  }, /corrections/i);

  // Admin marks Under Review -> Requests Corrections
  adminReviewPrototypeVerification({
    userId: recId,
    nextStatus: PROTOTYPE_VERIFICATION_STATUS.UNDER_REVIEW,
    adminId: 'admin-1',
  });
  assert.equal(getPrototypeRecruiterVerification(recId).status, 'UNDER_REVIEW');

  adminReviewPrototypeVerification({
    userId: recId,
    nextStatus: PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED,
    notes: 'Please upload a clearer office exterior photo.',
    adminId: 'admin-1',
  });
  assert.equal(getPrototypeRecruiterVerification(recId).status, 'CHANGES_REQUESTED');

  // Recruiter resubmits -> preserves previous review history cleanly
  const resubmitted = submitPrototypeCombinedVerification(recId, {
    physical: {
      businessAddress: '101 Innovation Road',
      city: 'Hyderabad',
      files: [{ id: 'f4', name: 'office-updated.jpg', size: 3500, type: 'image/jpeg' }],
    },
  });
  assert.equal(resubmitted.status, PROTOTYPE_VERIFICATION_STATUS.SUBMITTED);
  assert.equal(resubmitted.history.length, 4);

  // One-click Admin Approval marks Recruiter Verified
  adminReviewPrototypeVerification({
    userId: recId,
    nextStatus: PROTOTYPE_VERIFICATION_STATUS.APPROVED,
    notes: 'All sections verified cleanly.',
    adminId: 'admin-1',
  });
  assert.equal(getPrototypeRecruiterVerification(recId).status, 'APPROVED');
  assert.equal(getPrototypeUserAccount(recId).recruiterProfilePatch.verification_status, 'VERIFIED');
  assert.ok(getPrototypeAuditLogs().length >= 3);

  // Verification UI keeps unobtrusive provider note, single button, and Recruiter Verified label without 3-level blocks
  const verifSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/verification/pages/RecruiterVerificationPage.jsx'),
    'utf8'
  );
  assert.match(verifSrc, /Submit for Verification/);
  assert.match(verifSrc, /Recruiter Verified/);
  assert.match(verifSrc, /Simulated prototype check/);
  assert.equal(verifSrc.includes('Level 2 is locked'), false);
  assert.equal(verifSrc.includes('Level 3 is locked'), false);

  const authCtxSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/auth/context/AuthContext.jsx'), 'utf8');
  assert.match(authCtxSrc, /const isAdmin = dbRoles\.includes\('ADMIN'\)/);

  // Reset demo data clears local verification records cleanly
  resetPrototypeDemoData(recId, false);
  assert.equal(getAllPrototypeVerifications().length, 0);
});

test('5-step onboarding draft saving, age calculation, all 15 interest categories, demo personas, and workspace selection journeys work cleanly', () => {
  installMockLocalStorage();

  // Age calculation helper
  assert.ok(calculateAgeFromDob('1998-05-15') >= 27);
  assert.equal(calculateAgeFromDob('invalid-date'), null);

  // All 15 interest categories included
  assert.equal(INTEREST_CATEGORY_PRESETS.length, 15);
  assert.ok(INTEREST_CATEGORY_PRESETS.some((c) => c.name === 'Driving and Transportation'));
  assert.ok(INTEREST_CATEGORY_PRESETS.some((c) => c.name === 'Domestic and Personal Services'));

  // Intermediate onboarding draft saves and restores cleanly
  const newUserId = 'journey-user-1';
  savePrototypeOnboardingDraft(newUserId, 3, {
    fullName: 'Meena Devi',
    dateOfBirth: '1999-03-10',
    city: 'Vijayawada',
    countryCode: 'IN',
  });
  const loadedDraft = getPrototypeOnboardingDraft(newUserId);
  assert.equal(loadedDraft.step, 3);
  assert.equal(loadedDraft.fullName, 'Meena Devi');

  // Complete profile without selecting ADMIN
  const completed = savePrototypeOnboarding(newUserId, {
    fullName: 'Meena Devi',
    dateOfBirth: '1999-03-10',
    phone: '+91 90000 11111',
    countryCode: 'IN',
    stateRegion: 'Andhra Pradesh',
    city: 'Vijayawada',
    preferredLanguage: 'te',
    educationLevel: 'NO_FORMAL_EDUCATION',
    experienceBand: '1_TO_3_YEARS',
    skills: [{ name: 'Tailoring', custom: true }],
    interests: [{ name: 'Manufacturing' }],
    workTypes: ['FULL_TIME', 'DAILY_WAGE'],
    availability: 'AVAILABLE',
    workMode: 'ONSITE',
  });
  assert.equal(completed.onboardingCompleted, true);
  assert.equal(getPrototypeOnboardingDraft(newUserId), null);
  assert.equal(completed.roles.includes('ADMIN'), false);

  // Choose Job Seeker -> workspaceSelected=true & opens JOB_SEEKER
  const afterSeeker = selectPrototypeWorkspace(newUserId, 'JOB_SEEKER');
  assert.equal(afterSeeker.workspaceSelected, true);
  assert.equal(afterSeeker.activeWorkspace, 'JOB_SEEKER');
  assert.ok(afterSeeker.roles.includes('JOB_SEEKER'));

  // Enable Recruiter role & switch workspace cleanly (dual-role switching)
  const afterRecruiter = selectPrototypeWorkspace(newUserId, 'RECRUITER');
  assert.equal(afterRecruiter.activeWorkspace, 'RECRUITER');
  assert.deepEqual(afterRecruiter.roles.sort(), ['JOB_SEEKER', 'RECRUITER']);

  setPrototypeActiveWorkspace(newUserId, 'JOB_SEEKER');
  assert.equal(getPrototypeUserAccount(newUserId).activeWorkspace, 'JOB_SEEKER');

  // Demo personas (Arjun Reddy / TechNova Solutions, Priya Sharma / GreenField Services, Rahul Kumar)
  assert.equal(DEMO_ACCOUNT_PRESETS.arjunReddy.businessName, 'TechNova Solutions');
  assert.equal(DEMO_ACCOUNT_PRESETS.priyaSharma.businessName, 'GreenField Services');
  assert.equal(DEMO_ACCOUNT_PRESETS.rahulKumar.role, 'JOB_SEEKER');

  const seededArjun = ensurePrototypeUserSeed('demo-arjun', 'Arjun Reddy', 'arjun@technova.example');
  assert.equal(seededArjun.recruiterProfilePatch.business_name, 'TechNova Solutions');
  assert.equal(seededArjun.activeWorkspace, 'RECRUITER');

  const seededRahul = ensurePrototypeUserSeed('demo-rahul', 'Rahul Kumar', 'rahul@example.com');
  assert.equal(seededRahul.activeWorkspace, 'JOB_SEEKER');

  // Verify Topbar contains Switch Workspace & removes Role Hub link
  const topbarSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/navigation/Topbar.jsx'), 'utf8');
  const pubNavSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/PublicNavbar.jsx'), 'utf8');
  assert.match(topbarSrc, /Switch Workspace/);
  assert.equal(topbarSrc.includes('to="/hub"'), false);
  assert.equal(pubNavSrc.includes('Role Hub'), false);
});

test('Priority 4-5: Seeded demo personas, switcher, multi-recruiter jobs, seeker apply/withdraw, interviews, and Admin verification review', () => {
  installMockLocalStorage();

  const arjunId = DEMO_ACCOUNT_PRESETS.arjunReddy.userId;
  const priyaId = DEMO_ACCOUNT_PRESETS.priyaSharma.userId;
  const rahulId = DEMO_ACCOUNT_PRESETS.rahulKumar.userId;

  // 1. Seeded job counts: Arjun owns 2 IT jobs, Priya owns 2 Agriculture/Operations jobs
  const arjunJobs = getPrototypeJobs({ recruiterId: arjunId });
  const priyaJobs = getPrototypeJobs({ recruiterId: priyaId });
  assert.equal(arjunJobs.length, 2);
  assert.ok(arjunJobs.every((j) => j.job_categories?.name === 'Information Technology'));
  assert.equal(priyaJobs.length, 2);
  assert.ok(priyaJobs.every((j) => j.job_categories?.name === 'Agriculture'));

  // 2. Demo switcher toggles cleanly between Arjun, Priya, Rahul, and Live (null) without granting ADMIN
  const arjunPersona = setActiveDemoPersonaKey('arjunReddy');
  assert.equal(arjunPersona.userId, arjunId);
  assert.equal(getActiveDemoPersonaKey(), 'arjunReddy');
  assert.equal(getActiveDemoPersona().role, 'RECRUITER');
  assert.equal(getPrototypeUserAccount(arjunId).roles.includes('ADMIN'), false);

  // Arjun publishes a new 3rd IT job
  const arjunNewJob = upsertPrototypeJob(
    arjunId,
    {
      title: 'Full Stack Support Developer',
      description: 'Build internal portals at TechNova Solutions.',
      categoryName: 'Information Technology',
      countryCode: 'IN',
      city: 'Hyderabad',
      salaryMin: 40000,
      salaryMax: 55000,
      currencyCode: 'INR',
      vacancies: 2,
      skills: ['React', 'JavaScript'],
    },
    { isDraft: false, recruiterName: 'TechNova Solutions (Arjun Reddy)' }
  );
  assert.equal(getPrototypeJobs({ recruiterId: arjunId }).length, 3);
  assert.equal(getPrototypeJobs({ recruiterId: priyaId }).length, 2);

  // 3. Switch to Rahul Kumar -> discovers jobs from BOTH recruiters, saves & applies
  setActiveDemoPersonaKey('rahulKumar');
  assert.equal(getActiveDemoPersona().userId, rahulId);
  assert.ok(getPrototypeResumes(rahulId).length >= 1);

  const publishedAll = getPrototypeJobs({ status: 'PUBLISHED' });
  assert.ok(publishedAll.some((j) => j.id === arjunNewJob.id));
  assert.ok(publishedAll.some((j) => j.id === priyaJobs[0].id));

  togglePrototypeSavedJob(rahulId, priyaJobs[0].id, true);
  assert.ok(getPrototypeSavedJobIds(rahulId).includes(priyaJobs[0].id));

  const appToArjunNew = submitPrototypeApplication({
    workerId: rahulId,
    job: arjunNewJob,
    coverMessage: 'Ready to start immediately.',
    resumeName: 'Rahul_Kumar_Resume.pdf',
  });
  const appToPriya = submitPrototypeApplication({
    workerId: rahulId,
    job: priyaJobs[0],
    coverMessage: 'Strong coordination experience.',
  });

  // 4. Each recruiter sees ONLY applications to their own jobs
  const arjunApps = getPrototypeApplicationsForRecruiter(arjunId);
  const priyaApps = getPrototypeApplicationsForRecruiter(priyaId);
  assert.ok(arjunApps.some((a) => a.id === appToArjunNew.id));
  assert.equal(arjunApps.some((a) => a.id === appToPriya.id), false);
  assert.ok(priyaApps.some((a) => a.id === appToPriya.id));
  assert.equal(priyaApps.some((a) => a.id === appToArjunNew.id), false);

  // 5. Recruiter updates status -> schedules/reschedules interview -> extends offer; seeker withdraws other app
  updatePrototypeApplicationStatus(appToArjunNew.id, 'SHORTLISTED', 'Great profile match');
  const interview = schedulePrototypeInterview(appToArjunNew.id, {
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    interviewMode: 'ONLINE',
    meetingLink: 'https://meet.example.com/technova',
  });
  const rescheduled = updatePrototypeInterview(interview.id, {
    scheduledAt: new Date(Date.now() + 172_800_000).toISOString(),
    status: 'RESCHEDULED',
  });
  assert.equal(rescheduled.status, 'RESCHEDULED');

  const offer = createPrototypeHiringOffer(appToArjunNew.id, '2027-01-10');
  assert.equal(offer.employment_status, 'OFFERED');
  assert.equal(getPrototypeApplicationById(appToArjunNew.id).status, 'ACCEPTED');

  updatePrototypeApplicationStatus(appToPriya.id, 'WITHDRAWN');
  const rahulApps = getPrototypeApplicationsForWorker(rahulId);
  assert.equal(rahulApps.find((a) => a.id === appToPriya.id)?.status, 'WITHDRAWN');
  assert.equal(rahulApps.find((a) => a.id === appToArjunNew.id)?.status, 'ACCEPTED');

  // Direct messaging + read receipts
  const conv = findOrCreatePrototypeConversation({
    workerId: rahulId,
    recruiterId: arjunId,
    jobId: arjunNewJob.id,
    jobTitle: arjunNewJob.title,
  });
  const msg = sendPrototypeMessage(conv.id, rahulId, 'Excited to accept the offer call!');
  assert.equal(msg.read_at, null);
  const readCount = markPrototypeConversationMessagesRead(conv.id, arjunId);
  assert.equal(readCount, 1);
  assert.ok(getPrototypeMessages(conv.id).find((m) => m.id === msg.id)?.read_at);

  // 6. Admin reviews Priya Sharma's seeded SUBMITTED combined verification
  setActiveDemoPersonaKey(null);
  assert.equal(getActiveDemoPersonaKey(), null);
  ensureDemoShowcaseVerifications();
  const verifs = getAllPrototypeVerifications();
  assert.ok(verifs.some((v) => v.user_id === priyaId && v.prototype_status === 'SUBMITTED'));
  assert.ok(verifs.some((v) => v.user_id === arjunId && v.prototype_status === 'APPROVED'));

  adminReviewPrototypeVerification({
    userId: priyaId,
    nextStatus: PROTOTYPE_VERIFICATION_STATUS.APPROVED,
    notes: 'All GreenField Services documents verified.',
    adminId: 'real-admin-uuid',
  });
  assert.equal(getPrototypeRecruiterVerification(priyaId).status, 'APPROVED');

  // Strict Admin Access Privacy & Progressive Disclosure checks
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/components/navigation/DemoAccountSwitcher.jsx')),
    false
  );
  const authCtxSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/auth/context/AuthContext.jsx'), 'utf8');
  const protectedRouteSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/routes/ProtectedRoute.jsx'),
    'utf8'
  );
  const adminPageSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/admin/pages/AdminPage.jsx'), 'utf8');
  const serverAuthSrc = fs.readFileSync(path.join(ROOT, 'backend/src/middleware/auth.js'), 'utf8');
  const adminRoutesSrc = fs.readFileSync(path.join(ROOT, 'backend/src/modules/admin/adminRoutes.js'), 'utf8');

  // AuthContext derives ADMIN exclusively from verified database roles
  assert.match(authCtxSrc, /const isAdmin = dbRoles\.includes\('ADMIN'\)/);
  assert.equal(authCtxSrc.includes('switchDemoPersona'), false);

  // Unauthorized non-admin users are immediately redirected off /admin without rendering console content
  assert.match(protectedRouteSrc, /if \(requiredRole === 'ADMIN' && !isAdmin\)[\s\S]*<Navigate to=/);
  assert.match(adminPageSrc, /if \(!isAdmin \|\| !user\?\.id\)[\s\S]*<Navigate to=/);

  // Backend admin endpoints strictly require Supabase JWT + DB user_roles ADMIN check
  assert.match(adminRoutesSrc, /router\.use\(requireAuth, requireAdmin\)/);
  assert.match(serverAuthSrc, /\.from\('user_roles'\)[\s\S]*\.eq\('role', 'ADMIN'\)/);
});
