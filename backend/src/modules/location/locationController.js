const {
  createSupabaseUserClient,
  getSupabaseAdminClient,
} = require('../../config/supabase');
const {
  isValidIanaTimeZone,
  normalizeCountryCode,
  normalizeCurrencyCode,
  sanitizePublicJobLocationPayload,
  validateCoordinates,
  validatePostalCode,
} = require('./locationValidators');

async function validateLocationInput(req, res, next) {
  try {
    const body = req.body || {};
    const errors = [];

    const hasCountryInput =
      body.country_code !== undefined &&
      body.country_code !== null &&
      String(body.country_code).trim() !== '';
    const cc = normalizeCountryCode(body.country_code);
    let countryValid = !hasCountryInput || Boolean(cc);
    let suggestedCurrency = null;
    let suggestedTimezone = null;

    if (hasCountryInput && !cc) {
      errors.push('Country code must be a valid 2-letter ISO 3166-1 alpha-2 code.');
    }

    const hasCurrencyInput =
      body.currency_code !== undefined &&
      body.currency_code !== null &&
      String(body.currency_code).trim() !== '';
    const cur = normalizeCurrencyCode(body.currency_code);
    let currencyValid = !hasCurrencyInput || Boolean(cur);

    if (hasCurrencyInput && !cur) {
      errors.push('Currency code must be a valid 3-letter ISO 4217 code.');
    }

    const client =
      getSupabaseAdminClient() || createSupabaseUserClient(req.accessToken);
    if (client && (cc || cur)) {
      if (cc) {
        const { data: countryRow, error: countryErr } = await client
          .from('countries')
          .select('country_code, country_name, default_currency, default_timezone, is_active')
          .eq('country_code', cc)
          .maybeSingle();

        if (countryErr) throw countryErr;
        if (!countryRow || !countryRow.is_active) {
          countryValid = false;
          errors.push(`Country code "${cc}" is not an active WORKSPHERE country.`);
        } else {
          suggestedCurrency = countryRow.default_currency || null;
          suggestedTimezone = countryRow.default_timezone || null;
        }
      }

      if (cur) {
        const { data: curRow, error: curErr } = await client
          .from('currencies')
          .select('currency_code, currency_type, is_active')
          .eq('currency_code', cur)
          .maybeSingle();

        if (curErr) throw curErr;
        if (!curRow || !curRow.is_active || curRow.currency_type !== 'CURRENCY') {
          currencyValid = false;
          errors.push(`Currency code "${cur}" is not an active payment currency.`);
        }
      }
    }

    const postal = validatePostalCode(body.postal_code, cc);
    if (!postal.valid) {
      errors.push(postal.message);
    }

    const hasTzInput =
      body.time_zone !== undefined &&
      body.time_zone !== null &&
      String(body.time_zone).trim() !== '';
    const tz = hasTzInput ? String(body.time_zone).trim() : '';
    const timeZoneValid = !hasTzInput || isValidIanaTimeZone(tz);
    if (!timeZoneValid) {
      errors.push(`"${tz}" is not a recognized IANA time zone identifier.`);
    }

    const coords = validateCoordinates(body.latitude, body.longitude);
    if (!coords.valid) {
      errors.push(coords.message);
    }

    const sanitized = sanitizePublicJobLocationPayload(body);

    const overallValid = errors.length === 0;
    return res.status(overallValid ? 200 : 400).json({
      success: overallValid,
      valid: overallValid,
      countryValid,
      currencyValid,
      postalValid: postal.valid,
      timeZoneValid,
      coordsValid: coords.valid,
      suggestedCurrency,
      suggestedTimezone,
      normalized: {
        ...sanitized,
        time_zone: timeZoneValid && tz ? tz : null,
      },
      errors,
      disclaimer:
        'Format validation only. WORKSPHERE does not independently verify street addresses or postal codes.',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  validateLocationInput,
};
