const { config } = require('../config/env');
const { getSupabaseAdminClient } = require('../config/supabase');
const { runEmailDeliveryBatch } = require('../modules/notifications/emailDeliveryService');
(async () => {
  try {
    const result = await runEmailDeliveryBatch({client:getSupabaseAdminClient(),config});
    // Only aggregate counts; never log recipient data, provider response, or credentials.
    console.log(JSON.stringify(result));
    if (!result.configured || result.leaseLost > 0) process.exitCode = 1;
  } catch {
    console.error('Email delivery batch failed; check migration and worker configuration.');
    process.exitCode = 1;
  }
})();
