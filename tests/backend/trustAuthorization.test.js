const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function makeMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function createFakeQuery(result = { data: null, error: null }) {
  const chain = {
    _inserted: null,
    _updated: null,
    select() {
      return chain;
    },
    insert(payload) {
      chain._inserted = payload;
      return chain;
    },
    upsert(payload) {
      chain._inserted = payload;
      return chain;
    },
    update(payload) {
      chain._updated = payload;
      return chain;
    },
    delete() {
      return chain;
    },
    eq() {
      return chain;
    },
    neq() {
      return chain;
    },
    is() {
      return chain;
    },
    in() {
      return chain;
    },
    or() {
      return chain;
    },
    order() {
      return chain;
    },
    limit() {
      return chain;
    },
    maybeSingle: async () => result,
    single: async () => result,
    then(resolve) {
      return Promise.resolve(result).then(resolve);
    },
  };
  return chain;
}

test('Trust & Safety controller enforces verification, reporting, blocking, risk, appeal, and dispute permissions', async (t) => {
  const envPath = path.resolve(__dirname, '../../backend/src/config/env.js');
  const supaPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const trustCtrlPath = path.resolve(__dirname, '../../backend/src/modules/verification/trustController.js');
  const authPath = path.resolve(__dirname, '../../backend/src/middleware/auth.js');

  const origEnvCache = require.cache[envPath];
  const origSupaCache = require.cache[supaPath];
  const origTrustCache = require.cache[trustCtrlPath];
  const origAuthCache = require.cache[authPath];

  let nextAdminClient = null;
  let nextUserClient = null;

  require.cache[envPath] = {
    id: envPath,
    filename: envPath,
    loaded: true,
    exports: {
      config: { geminiModel: 'test' },
      hasServiceRoleConfig: () => true,
      hasAiProviderConfig: () => false,
    },
  };

  require.cache[supaPath] = {
    id: supaPath,
    filename: supaPath,
    loaded: true,
    exports: {
      createSupabaseUserClient: () => nextUserClient,
      getSupabaseAdminClient: () => nextAdminClient,
      getSupabaseAnonClient: () => null,
    },
  };

  delete require.cache[trustCtrlPath];
  delete require.cache[authPath];

  const trustController = require('../../backend/src/modules/verification/trustController');
  const { requireAdmin } = require('../../backend/src/middleware/auth');

  t.after(() => {
    delete require.cache[trustCtrlPath];
    delete require.cache[authPath];
    if (origEnvCache) require.cache[envPath] = origEnvCache;
    else delete require.cache[envPath];
    if (origSupaCache) require.cache[supaPath] = origSupaCache;
    else delete require.cache[supaPath];
    if (origTrustCache) require.cache[trustCtrlPath] = origTrustCache;
    if (origAuthCache) require.cache[authPath] = origAuthCache;
  });

  const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const jobId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const empId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  // 1. requireAdmin blocks ordinary workers with 403
  nextAdminClient = {
    from: () => createFakeQuery({ data: null, error: null }),
  };
  {
    const res = makeMockRes();
    let passedNext = false;
    await requireAdmin({ user: { id: userA }, accessToken: 'tok' }, res, () => {
      passedNext = true;
    });
    assert.equal(passedNext, false);
    assert.equal(res.statusCode, 403);
  }

  // 2. Ordinary worker cannot request BUSINESS_REGISTRATION verification (403)
  nextUserClient = {
    from: () => createFakeQuery({ data: null, error: null }),
  };
  nextAdminClient = {
    from: () => createFakeQuery({ data: [], error: null }),
  };
  {
    const res = makeMockRes();
    await trustController.submitVerificationRequest(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: {
          verification_type: 'BUSINESS_REGISTRATION',
          details: 'Registered company incorporation details.',
          verification_status: 'VERIFIED',
        },
      },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'ROLE_REQUIRED');
  }

  // 3. Valid verification submission ignores spoofed status & user_id, forces PENDING
  let capturedInsert = null;
  nextAdminClient = {
    from(table) {
      if (table === 'verification_records') {
        const q = createFakeQuery({ data: [], error: null });
        q.insert = (payload) => {
          capturedInsert = payload;
          return createFakeQuery({
            data: { id: 'verif-1', ...payload, created_at: new Date().toISOString() },
            error: null,
          });
        };
        return q;
      }
      return createFakeQuery({ data: null, error: null });
    },
  };
  {
    const res = makeMockRes();
    await trustController.submitVerificationRequest(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: {
          user_id: userB,
          verification_type: 'IDENTITY_BASIC',
          verification_status: 'VERIFIED',
          details: 'Driver and warehouse safety identity attestation.',
          jurisdiction: 'Telangana, IN',
        },
      },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 201);
    assert.equal(capturedInsert.user_id, userA);
    assert.equal(capturedInsert.verification_status, 'PENDING');
    assert.equal(capturedInsert.reviewer_id, null);
    assert.equal(capturedInsert.verified_at, null);
  }

  // 4. Self-block prevention (400) & bidirectional block detection
  {
    const res = makeMockRes();
    await trustController.createBlock(
      { user: { id: userA }, accessToken: 'tok', body: { target_user_id: userA } },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, 'SELF_BLOCK_FORBIDDEN');
  }

  nextAdminClient = {
    from: () =>
      createFakeQuery({
        data: [{ blocker_id: userB, blocked_user_id: userA }],
        error: null,
      }),
  };
  {
    const res = makeMockRes();
    await trustController.getBlockStatus(
      { user: { id: userA }, accessToken: 'tok', params: { targetUserId: userB } },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.blockedByMe, false);
    assert.equal(res.body.data.blockedMe, true);
    assert.equal(res.body.data.isBlocked, true);
  }

  // 5. Self-report and self-job report prevention
  nextUserClient = {
    from: () => createFakeQuery({ data: { id: jobId, recruiter_id: userA }, error: null }),
  };
  {
    const resSelfUser = makeMockRes();
    await trustController.submitSafetyReport(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: { reported_user_id: userA, reason: 'Harassment' },
      },
      resSelfUser,
      (err) => {
        throw err;
      }
    );
    assert.equal(resSelfUser.statusCode, 400);
    assert.equal(resSelfUser.body.code, 'SELF_REPORT_FORBIDDEN');

    const resOwnJob = makeMockRes();
    await trustController.submitSafetyReport(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: { job_id: jobId, reason: 'Scam' },
      },
      resOwnJob,
      (err) => {
        throw err;
      }
    );
    assert.equal(resOwnJob.statusCode, 400);
    assert.equal(resOwnJob.body.code, 'SELF_JOB_REPORT_FORBIDDEN');
  }

  // 5b. Job report rejects mismatched reported_user_id attribution (400)
  nextUserClient = {
    from: () => createFakeQuery({ data: { id: jobId, recruiter_id: userB }, error: null }),
  };
  {
    const resMismatch = makeMockRes();
    await trustController.submitSafetyReport(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: {
          job_id: jobId,
          reported_user_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          reason: 'Misleading pay',
        },
      },
      resMismatch,
      (err) => {
        throw err;
      }
    );
    assert.equal(resMismatch.statusCode, 400);
    assert.equal(resMismatch.body.code, 'INVALID_REPORTED_USER');
  }

  // 6. Job safety analyze denies non-owner non-admin (403)
  nextAdminClient = {
    from: () => createFakeQuery({ data: { id: jobId, recruiter_id: userB }, error: null }),
  };
  nextUserClient = {
    from: () => createFakeQuery({ data: null, error: null }),
  };
  {
    const res = makeMockRes();
    await trustController.analyzeJobSafety(
      { user: { id: userA }, accessToken: 'tok', params: { jobId } },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'FORBIDDEN');
  }

  // 7. Moderation appeal denies non-owner job appeal (403)
  nextUserClient = {
    from: () => createFakeQuery({ data: { id: jobId, recruiter_id: userB }, error: null }),
  };
  {
    const res = makeMockRes();
    await trustController.submitModerationAppeal(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: {
          job_id: jobId,
          reason: 'Please restore',
          details: 'Trying to appeal another user listing should fail.',
        },
      },
      res,
      (err) => {
        throw err;
      }
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'JOB_OWNERSHIP_REQUIRED');
  }

  // 8. Employment dispute rejects non-participants (403) and masks admin_notes on GET
  nextUserClient = {
    from(table) {
      if (table === 'employment_records') {
        return createFakeQuery({
          data: {
            id: empId,
            job_id: jobId,
            worker_id: userB,
            recruiter_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
            employment_status: 'JOINED',
          },
          error: null,
        });
      }
      if (table === 'user_roles') {
        return createFakeQuery({ data: null, error: null });
      }
      return createFakeQuery({
        data: [
          {
            id: 'disp-1',
            employment_record_id: empId,
            reporter_id: userA,
            reported_user_id: userB,
            category: 'UNPAID_WAGES',
            title: 'Unpaid shift',
            description: 'Work was completed.',
            status: 'UNDER_REVIEW',
            admin_notes: 'Confidential internal moderator check',
            resolution: null,
          },
        ],
        error: null,
      });
    },
  };
  {
    const resPost = makeMockRes();
    await trustController.submitEmploymentDispute(
      {
        user: { id: userA },
        accessToken: 'tok',
        body: {
          employment_record_id: empId,
          category: 'UNPAID_WAGES',
          title: 'Unpaid completed work',
          description: 'Worker claims they were not paid for completed shift work.',
        },
      },
      resPost,
      (err) => {
        throw err;
      }
    );
    assert.equal(resPost.statusCode, 403);
    assert.equal(resPost.body.code, 'PARTICIPANT_REQUIRED');

    const resGet = makeMockRes();
    await trustController.listMyDisputes(
      { user: { id: userA }, accessToken: 'tok' },
      resGet,
      (err) => {
        throw err;
      }
    );
    assert.equal(resGet.statusCode, 200);
    assert.equal(resGet.body.data[0].admin_notes, null);
  }

  // 9. Dispute withdrawal validates UUID, maps RPC errors cleanly, and strips admin_notes
  {
    const resInvalid = makeMockRes();
    await trustController.withdrawEmploymentDispute(
      { user: { id: userA }, accessToken: 'tok', params: { id: 'not-a-uuid' }, body: {} },
      resInvalid,
      (err) => {
        throw err;
      }
    );
    assert.equal(resInvalid.statusCode, 400);
    assert.equal(resInvalid.body.code, 'INVALID_DISPUTE_ID');

    nextUserClient = {
      async rpc() {
        return {
          data: null,
          error: { code: '42501', message: 'Only the dispute reporter can withdraw this dispute' },
        };
      },
    };
    const resForbidden = makeMockRes();
    await trustController.withdrawEmploymentDispute(
      { user: { id: userA }, accessToken: 'tok', params: { id: empId }, body: {} },
      resForbidden,
      (err) => {
        throw err;
      }
    );
    assert.equal(resForbidden.statusCode, 403);
    assert.equal(resForbidden.body.code, 'DISPUTE_WITHDRAW_FORBIDDEN');

    nextUserClient = {
      async rpc() {
        return {
          data: null,
          error: { code: 'P0001', message: 'Resolved, rejected, or already withdrawn disputes cannot be withdrawn' },
        };
      },
    };
    const resConflict = makeMockRes();
    await trustController.withdrawEmploymentDispute(
      { user: { id: userA }, accessToken: 'tok', params: { id: empId }, body: {} },
      resConflict,
      (err) => {
        throw err;
      }
    );
    assert.equal(resConflict.statusCode, 409);
    assert.equal(resConflict.body.code, 'DISPUTE_NOT_WITHDRAWABLE');

    let capturedRpc = null;
    nextUserClient = {
      async rpc(fnName, params) {
        capturedRpc = { fnName, params };
        return {
          data: {
            id: empId,
            status: 'WITHDRAWN',
            admin_notes: 'Should never leak back to reporter',
          },
          error: null,
        };
      },
    };
    const resOk = makeMockRes();
    await trustController.withdrawEmploymentDispute(
      {
        user: { id: userA },
        accessToken: 'tok',
        params: { id: empId },
        body: { reason: '  Settled with employer  ' },
      },
      resOk,
      (err) => {
        throw err;
      }
    );
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.data.status, 'WITHDRAWN');
    assert.equal(resOk.body.data.admin_notes, null);
    assert.deepEqual(capturedRpc, {
      fnName: 'withdraw_employment_dispute',
      params: {
        p_dispute_id: empId,
        p_reason: 'Settled with employer',
      },
    });
  }

  // 10. Verification document attachment & preview enforce ownership, path isolation, and PENDING/VERIFIED state
  {
    const vrId = '99999999-9999-4999-8999-999999999999';
    // Worker cannot attach document to another user's verification path
    nextAdminClient = {
      from: () => createFakeQuery({ data: { id: vrId, user_id: userB, verification_status: 'PENDING', document_path: null }, error: null }),
    };
    const resOtherPath = makeMockRes();
    await trustController.attachVerificationDocument(
      {
        user: { id: userA },
        params: { id: vrId },
        body: {
          document_path: `${userB}/${vrId}/spoof.pdf`,
          document_name: 'spoof.pdf',
          document_mime_type: 'application/pdf',
          document_size: 1024,
        },
      },
      resOtherPath,
      (err) => { throw err; }
    );
    assert.equal(resOtherPath.statusCode, 400);
    assert.equal(resOtherPath.body.code, 'INVALID_DOCUMENT_PATH');

    // Cross-user record ownership is rejected (403)
    const resOtherOwner = makeMockRes();
    await trustController.attachVerificationDocument(
      {
        user: { id: userA },
        params: { id: vrId },
        body: {
          document_path: `${userA}/${vrId}/id.pdf`,
          document_name: 'id.pdf',
          document_mime_type: 'application/pdf',
          document_size: 2048,
        },
      },
      resOtherOwner,
      (err) => { throw err; }
    );
    assert.equal(resOtherOwner.statusCode, 403);

    // Rejected/expired verification documents cannot be previewed by owner (403)
    nextAdminClient = {
      from: () =>
        createFakeQuery({
          data: {
            id: vrId,
            user_id: userA,
            verification_status: 'REJECTED',
            expires_at: null,
            document_path: `${userA}/${vrId}/id.pdf`,
            document_name: 'id.pdf',
          },
          error: null,
        }),
    };
    const resRejectedPreview = makeMockRes();
    await trustController.getMyVerificationDocumentUrl(
      { user: { id: userA }, params: { id: vrId } },
      resRejectedPreview,
      (err) => { throw err; }
    );
    assert.equal(resRejectedPreview.statusCode, 403);
    assert.equal(resRejectedPreview.body.code, 'DOCUMENT_ACCESS_RESTRICTED');

    // Unrelated user cannot preview userA's verification document (403)
    nextAdminClient = {
      from: () =>
        createFakeQuery({
          data: {
            id: vrId,
            user_id: userA,
            verification_status: 'PENDING',
            expires_at: null,
            document_path: `${userA}/${vrId}/id.pdf`,
            document_name: 'id.pdf',
          },
          error: null,
        }),
    };
    const resOutsiderPreview = makeMockRes();
    await trustController.getMyVerificationDocumentUrl(
      { user: { id: userB }, params: { id: vrId } },
      resOutsiderPreview,
      (err) => { throw err; }
    );
    assert.equal(resOutsiderPreview.statusCode, 403);

    // Owner preview on PENDING record returns 60-second signed URL
    nextAdminClient = {
      from: () =>
        createFakeQuery({
          data: {
            id: vrId,
            user_id: userA,
            verification_status: 'PENDING',
            expires_at: null,
            document_path: `${userA}/${vrId}/id.pdf`,
            document_name: 'id.pdf',
          },
          error: null,
        }),
      storage: {
        from(bucket) {
          assert.equal(bucket, 'verification-documents');
          return {
            createSignedUrl: async (pathArg, ttl) => ({
              data: { signedUrl: `https://signed.example/${pathArg}?ttl=${ttl}` },
              error: null,
            }),
          };
        },
      },
    };
    const resOwnerPreview = makeMockRes();
    await trustController.getMyVerificationDocumentUrl(
      { user: { id: userA }, params: { id: vrId } },
      resOwnerPreview,
      (err) => { throw err; }
    );
    assert.equal(resOwnerPreview.statusCode, 200);
    assert.equal(resOwnerPreview.body.data.expiresIn, 60);
    assert.match(resOwnerPreview.body.data.signedUrl, /ttl=60$/);
  }
});
