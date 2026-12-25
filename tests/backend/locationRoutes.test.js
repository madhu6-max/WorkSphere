const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = require('./helpers/offlineApp');
const {
  isValidIanaTimeZone,
  normalizeCountryCode,
  normalizeCurrencyCode,
  sanitizePublicJobLocationPayload,
  validateCoordinates,
  validatePostalCode,
} = require('../../backend/src/modules/location/locationValidators');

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

test('ISO country/currency normalizers, IANA timezone validator, postal rules, and coordinate checks work accurately', () => {
  assert.equal(normalizeCountryCode(' in '), 'IN');
  assert.equal(normalizeCountryCode('India'), '');
  assert.equal(normalizeCurrencyCode(' usd '), 'USD');
  assert.equal(normalizeCurrencyCode('123'), '');

  assert.equal(isValidIanaTimeZone('Asia/Kolkata'), true);
  assert.equal(isValidIanaTimeZone('America/New_York'), true);
  assert.equal(isValidIanaTimeZone('Mars/Olympus'), false);

  // Country-specific postal code checks
  assert.equal(validatePostalCode('500081', 'IN').valid, true);
  assert.equal(validatePostalCode('5000', 'IN').valid, false);
  assert.equal(validatePostalCode('SW1A 1AA', 'GB').valid, true);
  assert.equal(validatePostalCode('', 'IN').valid, true);
  assert.equal(validatePostalCode('', 'AE').valid, true);
  assert.equal(validatePostalCode('90210-1234', 'US').valid, true);
  assert.equal(validatePostalCode('ABCDE', 'US').valid, false);
  assert.equal(validatePostalCode('POST-99', 'ZZ').valid, true);

  // Coordinates & privacy sanitization
  assert.equal(validateCoordinates(17.385, 78.4867).hasCoordinates, true);
  assert.equal(validateCoordinates(95, 78).valid, false);
  assert.equal(validateCoordinates(17.385, '').valid, false);

  const sanitized = sanitizePublicJobLocationPayload({
    country_code: 'in',
    currency_code: 'inr',
    state_region: 'Telangana',
    city: 'Hyderabad',
    locality: 'Madhapur',
    postal_code: '500081',
    address_line_1: 'Flat 302, Private Residency',
    address_line_2: 'Confidential Home Street',
    latitude: 17.4483,
    longitude: 78.3915,
  });

  assert.equal(sanitized.country_code, 'IN');
  assert.equal(sanitized.currency_code, 'INR');
  assert.equal(sanitized.privacyStrippedPrivateLines, true);
  assert.equal(sanitized.address_line_1, undefined);
  assert.equal(sanitized.latitude, 17.4483);
});

test('POST /api/location/validate enforces authentication (401)', async () => {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/location/validate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.token',
      },
      body: JSON.stringify({ country_code: 'IN', postal_code: '500081' }),
    });
    assert.equal(res.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('locationController validates country, currency, postal code, and timezone against DB rows', async (t) => {
  const supaPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const locCtrlPath = path.resolve(__dirname, '../../backend/src/modules/location/locationController.js');
  const origSupa = require.cache[supaPath];
  const origCtrl = require.cache[locCtrlPath];

  require.cache[supaPath] = {
    id: supaPath,
    filename: supaPath,
    loaded: true,
    exports: {
      createSupabaseUserClient: () => null,
      getSupabaseAnonClient: () => null,
      getSupabaseAdminClient: () => ({
        from(table) {
          let queriedVal = '';
          const chain = {
            select() {
              return chain;
            },
            eq(col, val) {
              queriedVal = val;
              return chain;
            },
            async maybeSingle() {
              if (table === 'countries' && queriedVal === 'IN') {
                return {
                  data: {
                    country_code: 'IN',
                    country_name: 'India',
                    default_currency: 'INR',
                    default_timezone: 'Asia/Kolkata',
                    is_active: true,
                  },
                  error: null,
                };
              }
              if (table === 'currencies' && queriedVal === 'INR') {
                return {
                  data: {
                    currency_code: 'INR',
                    currency_type: 'CURRENCY',
                    is_active: true,
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            },
          };
          return chain;
        },
      }),
    },
  };
  delete require.cache[locCtrlPath];
  const locationController = require('../../backend/src/modules/location/locationController');

  t.after(() => {
    delete require.cache[locCtrlPath];
    if (origSupa) require.cache[supaPath] = origSupa;
    else delete require.cache[supaPath];
    if (origCtrl) require.cache[locCtrlPath] = origCtrl;
  });

  // Valid request
  const resOk = makeMockRes();
  await locationController.validateLocationInput(
    {
      accessToken: 'tok',
      body: {
        country_code: 'IN',
        currency_code: 'INR',
        postal_code: '500081',
        time_zone: 'Asia/Kolkata',
        latitude: 17.385,
        longitude: 78.4867,
      },
    },
    resOk,
    (err) => {
      throw err;
    }
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.body.valid, true);
  assert.equal(resOk.body.suggestedCurrency, 'INR');
  assert.equal(resOk.body.suggestedTimezone, 'Asia/Kolkata');

  // Invalid postal + invalid timezone + unknown country rejected with 400
  const resBad = makeMockRes();
  await locationController.validateLocationInput(
    {
      accessToken: 'tok',
      body: {
        country_code: 'XX',
        currency_code: 'INR',
        postal_code: 'INVALID',
        time_zone: 'Bad/Timezone',
      },
    },
    resBad,
    (err) => {
      throw err;
    }
  );
  assert.equal(resBad.statusCode, 400);
  assert.equal(resBad.body.valid, false);
  assert.ok(resBad.body.errors.length >= 2);
});
