-- WORKSPHERE
-- Migration 014: Populate public.countries.default_currency from ISO 4217 currency codes
-- Reference Dataset: https://www.iban.com/currency-codes
-- Reference Basis: IBAN country/territory currency table updated 2026-11-18,
--                  based on the SIX ISO 4217 List One published 2026-09-17.
-- Coverage: All 249 ISO 3166-1 alpha-2 country/territory records in public.countries
--           (246 mapped to active ISO 4217 CURRENCY codes; 3 set to NULL: AQ, GS, PS).
-- Multi-currency notes:
--   - Primary local legal-tender currency chosen over secondary/foreign or fund codes
--     (e.g., BT -> BTN, BO -> BOB, CH -> CHF, CL -> CLP, CO -> COP, HT -> HTG,
--      LS -> LSL, MX -> MXN, NA -> NAD, PA -> PAB, US -> USD, UY -> UYU, VE -> VES).
--   - SV -> USD (USD is the active circulating legal tender in El Salvador; SVC is non-circulating).
--   - BG -> EUR, ZW -> ZWG, CW/SX -> XCG, CU -> CUP, IN -> INR.
-- Safe to rerun: updates only rows whose default_currency differs (IS DISTINCT FROM).
-- Does not create tables, alter schemas, or delete/overwrite other country columns.

BEGIN;

DO $$
DECLARE
    v_mappings CONSTANT jsonb := '[
        ["AD", "EUR"],
        ["AE", "AED"],
        ["AF", "AFN"],
        ["AG", "XCD"],
        ["AI", "XCD"],
        ["AL", "ALL"],
        ["AM", "AMD"],
        ["AO", "AOA"],
        ["AQ", null],
        ["AR", "ARS"],
        ["AS", "USD"],
        ["AT", "EUR"],
        ["AU", "AUD"],
        ["AW", "AWG"],
        ["AX", "EUR"],
        ["AZ", "AZN"],
        ["BA", "BAM"],
        ["BB", "BBD"],
        ["BD", "BDT"],
        ["BE", "EUR"],
        ["BF", "XOF"],
        ["BG", "EUR"],
        ["BH", "BHD"],
        ["BI", "BIF"],
        ["BJ", "XOF"],
        ["BL", "EUR"],
        ["BM", "BMD"],
        ["BN", "BND"],
        ["BO", "BOB"],
        ["BQ", "USD"],
        ["BR", "BRL"],
        ["BS", "BSD"],
        ["BT", "BTN"],
        ["BV", "NOK"],
        ["BW", "BWP"],
        ["BY", "BYN"],
        ["BZ", "BZD"],
        ["CA", "CAD"],
        ["CC", "AUD"],
        ["CD", "CDF"],
        ["CF", "XAF"],
        ["CG", "XAF"],
        ["CH", "CHF"],
        ["CI", "XOF"],
        ["CK", "NZD"],
        ["CL", "CLP"],
        ["CM", "XAF"],
        ["CN", "CNY"],
        ["CO", "COP"],
        ["CR", "CRC"],
        ["CU", "CUP"],
        ["CV", "CVE"],
        ["CW", "XCG"],
        ["CX", "AUD"],
        ["CY", "EUR"],
        ["CZ", "CZK"],
        ["DE", "EUR"],
        ["DJ", "DJF"],
        ["DK", "DKK"],
        ["DM", "XCD"],
        ["DO", "DOP"],
        ["DZ", "DZD"],
        ["EC", "USD"],
        ["EE", "EUR"],
        ["EG", "EGP"],
        ["EH", "MAD"],
        ["ER", "ERN"],
        ["ES", "EUR"],
        ["ET", "ETB"],
        ["FI", "EUR"],
        ["FJ", "FJD"],
        ["FK", "FKP"],
        ["FM", "USD"],
        ["FO", "DKK"],
        ["FR", "EUR"],
        ["GA", "XAF"],
        ["GB", "GBP"],
        ["GD", "XCD"],
        ["GE", "GEL"],
        ["GF", "EUR"],
        ["GG", "GBP"],
        ["GH", "GHS"],
        ["GI", "GIP"],
        ["GL", "DKK"],
        ["GM", "GMD"],
        ["GN", "GNF"],
        ["GP", "EUR"],
        ["GQ", "XAF"],
        ["GR", "EUR"],
        ["GS", null],
        ["GT", "GTQ"],
        ["GU", "USD"],
        ["GW", "XOF"],
        ["GY", "GYD"],
        ["HK", "HKD"],
        ["HM", "AUD"],
        ["HN", "HNL"],
        ["HR", "EUR"],
        ["HT", "HTG"],
        ["HU", "HUF"],
        ["ID", "IDR"],
        ["IE", "EUR"],
        ["IL", "ILS"],
        ["IM", "GBP"],
        ["IN", "INR"],
        ["IO", "USD"],
        ["IQ", "IQD"],
        ["IR", "IRR"],
        ["IS", "ISK"],
        ["IT", "EUR"],
        ["JE", "GBP"],
        ["JM", "JMD"],
        ["JO", "JOD"],
        ["JP", "JPY"],
        ["KE", "KES"],
        ["KG", "KGS"],
        ["KH", "KHR"],
        ["KI", "AUD"],
        ["KM", "KMF"],
        ["KN", "XCD"],
        ["KP", "KPW"],
        ["KR", "KRW"],
        ["KW", "KWD"],
        ["KY", "KYD"],
        ["KZ", "KZT"],
        ["LA", "LAK"],
        ["LB", "LBP"],
        ["LC", "XCD"],
        ["LI", "CHF"],
        ["LK", "LKR"],
        ["LR", "LRD"],
        ["LS", "LSL"],
        ["LT", "EUR"],
        ["LU", "EUR"],
        ["LV", "EUR"],
        ["LY", "LYD"],
        ["MA", "MAD"],
        ["MC", "EUR"],
        ["MD", "MDL"],
        ["ME", "EUR"],
        ["MF", "EUR"],
        ["MG", "MGA"],
        ["MH", "USD"],
        ["MK", "MKD"],
        ["ML", "XOF"],
        ["MM", "MMK"],
        ["MN", "MNT"],
        ["MO", "MOP"],
        ["MP", "USD"],
        ["MQ", "EUR"],
        ["MR", "MRU"],
        ["MS", "XCD"],
        ["MT", "EUR"],
        ["MU", "MUR"],
        ["MV", "MVR"],
        ["MW", "MWK"],
        ["MX", "MXN"],
        ["MY", "MYR"],
        ["MZ", "MZN"],
        ["NA", "NAD"],
        ["NC", "XPF"],
        ["NE", "XOF"],
        ["NF", "AUD"],
        ["NG", "NGN"],
        ["NI", "NIO"],
        ["NL", "EUR"],
        ["NO", "NOK"],
        ["NP", "NPR"],
        ["NR", "AUD"],
        ["NU", "NZD"],
        ["NZ", "NZD"],
        ["OM", "OMR"],
        ["PA", "PAB"],
        ["PE", "PEN"],
        ["PF", "XPF"],
        ["PG", "PGK"],
        ["PH", "PHP"],
        ["PK", "PKR"],
        ["PL", "PLN"],
        ["PM", "EUR"],
        ["PN", "NZD"],
        ["PR", "USD"],
        ["PS", null],
        ["PT", "EUR"],
        ["PW", "USD"],
        ["PY", "PYG"],
        ["QA", "QAR"],
        ["RE", "EUR"],
        ["RO", "RON"],
        ["RS", "RSD"],
        ["RU", "RUB"],
        ["RW", "RWF"],
        ["SA", "SAR"],
        ["SB", "SBD"],
        ["SC", "SCR"],
        ["SD", "SDG"],
        ["SE", "SEK"],
        ["SG", "SGD"],
        ["SH", "SHP"],
        ["SI", "EUR"],
        ["SJ", "NOK"],
        ["SK", "EUR"],
        ["SL", "SLE"],
        ["SM", "EUR"],
        ["SN", "XOF"],
        ["SO", "SOS"],
        ["SR", "SRD"],
        ["SS", "SSP"],
        ["ST", "STN"],
        ["SV", "USD"],
        ["SX", "XCG"],
        ["SY", "SYP"],
        ["SZ", "SZL"],
        ["TC", "USD"],
        ["TD", "XAF"],
        ["TF", "EUR"],
        ["TG", "XOF"],
        ["TH", "THB"],
        ["TJ", "TJS"],
        ["TK", "NZD"],
        ["TL", "USD"],
        ["TM", "TMT"],
        ["TN", "TND"],
        ["TO", "TOP"],
        ["TR", "TRY"],
        ["TT", "TTD"],
        ["TV", "AUD"],
        ["TW", "TWD"],
        ["TZ", "TZS"],
        ["UA", "UAH"],
        ["UG", "UGX"],
        ["UM", "USD"],
        ["US", "USD"],
        ["UY", "UYU"],
        ["UZ", "UZS"],
        ["VA", "EUR"],
        ["VC", "XCD"],
        ["VE", "VES"],
        ["VG", "USD"],
        ["VI", "USD"],
        ["VN", "VND"],
        ["VU", "VUV"],
        ["WF", "XPF"],
        ["WS", "WST"],
        ["YE", "YER"],
        ["YT", "EUR"],
        ["ZA", "ZAR"],
        ["ZM", "ZMW"],
        ["ZW", "ZWG"]
    ]'::jsonb;
    v_mapping_count integer;
    v_distinct_mapping_count integer;
    v_country_count integer;
    v_unknown_countries text;
    v_unmapped_countries text;
    v_missing_currencies text;
    v_non_currency_codes text;
BEGIN
    SELECT COUNT(*), COUNT(DISTINCT (elem ->> 0)::char(2))
    INTO v_mapping_count, v_distinct_mapping_count
    FROM jsonb_array_elements(v_mappings) AS elem;

    IF v_mapping_count <> 249 OR v_distinct_mapping_count <> 249 THEN
        RAISE EXCEPTION 'Country-currency mapping must contain exactly 249 unique country codes (found % rows, % distinct).',
            v_mapping_count, v_distinct_mapping_count;
    END IF;

    SELECT COUNT(*)
    INTO v_country_count
    FROM public.countries;

    IF v_country_count <> 249 THEN
        RAISE EXCEPTION 'Expected 249 records in public.countries, but found %.', v_country_count;
    END IF;

    SELECT string_agg(m.country_code, ', ' ORDER BY m.country_code)
    INTO v_unknown_countries
    FROM (
        SELECT (elem ->> 0)::char(2) AS country_code
        FROM jsonb_array_elements(v_mappings) AS elem
    ) AS m
    LEFT JOIN public.countries AS c
        ON c.country_code = m.country_code
    WHERE c.country_code IS NULL;

    IF v_unknown_countries IS NOT NULL THEN
        RAISE EXCEPTION 'Mapping contains unknown country_code(s) not present in public.countries: %',
            v_unknown_countries;
    END IF;

    SELECT string_agg(c.country_code, ', ' ORDER BY c.country_code)
    INTO v_unmapped_countries
    FROM public.countries AS c
    LEFT JOIN (
        SELECT (elem ->> 0)::char(2) AS country_code
        FROM jsonb_array_elements(v_mappings) AS elem
    ) AS m
        ON m.country_code = c.country_code
    WHERE m.country_code IS NULL;

    IF v_unmapped_countries IS NOT NULL THEN
        RAISE EXCEPTION 'Missing mapping(s) for public.countries record(s): %',
            v_unmapped_countries;
    END IF;

    SELECT string_agg(DISTINCT m.default_currency, ', ' ORDER BY m.default_currency)
    INTO v_missing_currencies
    FROM (
        SELECT (elem ->> 1)::char(3) AS default_currency
        FROM jsonb_array_elements(v_mappings) AS elem
        WHERE (elem ->> 1) IS NOT NULL
    ) AS m
    LEFT JOIN public.currencies AS cur
        ON cur.currency_code = m.default_currency
    WHERE cur.currency_code IS NULL;

    IF v_missing_currencies IS NOT NULL THEN
        RAISE EXCEPTION 'Mapping references currency_code(s) missing from public.currencies: %',
            v_missing_currencies;
    END IF;

    SELECT string_agg(DISTINCT cur.currency_code || ' (' || cur.currency_type || ')', ', ' ORDER BY cur.currency_code || ' (' || cur.currency_type || ')')
    INTO v_non_currency_codes
    FROM (
        SELECT (elem ->> 1)::char(3) AS default_currency
        FROM jsonb_array_elements(v_mappings) AS elem
        WHERE (elem ->> 1) IS NOT NULL
    ) AS m
    JOIN public.currencies AS cur
        ON cur.currency_code = m.default_currency
    WHERE cur.currency_type <> 'CURRENCY';

    IF v_non_currency_codes IS NOT NULL THEN
        RAISE EXCEPTION 'Mapping cannot assign non-payment currency_type code(s) as default_currency: %',
            v_non_currency_codes;
    END IF;

    UPDATE public.countries AS c
    SET default_currency = m.default_currency
    FROM (
        SELECT
            (elem ->> 0)::char(2) AS country_code,
            (elem ->> 1)::char(3) AS default_currency
        FROM jsonb_array_elements(v_mappings) AS elem
    ) AS m
    WHERE c.country_code = m.country_code
      AND c.default_currency IS DISTINCT FROM m.default_currency;
END $$;

COMMIT;

-- ============================================================================
-- Read-Only Verification Queries (run manually after applying migration)
-- ============================================================================
--
-- 1. Total countries (expected: 249):
-- SELECT COUNT(*) AS total_countries
-- FROM public.countries;
--
-- 2. Mapped and unmapped countries (expected: 246 mapped, 3 unmapped: AQ, GS, PS):
-- SELECT
--     COUNT(*) FILTER (WHERE default_currency IS NOT NULL) AS mapped_countries,
--     COUNT(*) FILTER (WHERE default_currency IS NULL) AS unmapped_countries
-- FROM public.countries;
--
-- SELECT country_code, country_name, default_currency
-- FROM public.countries
-- WHERE default_currency IS NULL
-- ORDER BY country_code;
--
-- 3. Invalid currency mappings (missing from public.currencies or non-CURRENCY type; expected: 0 rows):
-- SELECT c.country_code, c.country_name, c.default_currency, cur.currency_type
-- FROM public.countries AS c
-- LEFT JOIN public.currencies AS cur
--     ON cur.currency_code = c.default_currency
-- WHERE c.default_currency IS NOT NULL
--   AND (cur.currency_code IS NULL OR cur.currency_type <> 'CURRENCY')
-- ORDER BY c.country_code;
--
-- 4. Spot-check India, United States, United Kingdom, Germany, Japan, and Zimbabwe
--    (expected: IN=INR, US=USD, GB=GBP, DE=EUR, JP=JPY, ZW=ZWG):
-- SELECT country_code, country_name, default_currency
-- FROM public.countries
-- WHERE country_code IN ('IN', 'US', 'GB', 'DE', 'JP', 'ZW')
-- ORDER BY country_code;
--
-- 5. Duplicate country codes (expected: 0 rows):
-- SELECT country_code, COUNT(*) AS occurrences
-- FROM public.countries
-- GROUP BY country_code
-- HAVING COUNT(*) > 1;
