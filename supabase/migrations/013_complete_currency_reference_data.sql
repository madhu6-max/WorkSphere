-- WORKSPHERE
-- Migration 013: Complete ISO 4217 currency, fund, precious metal, and special code reference data
-- Source: ISO 4217 List One ("Current currencies & funds")
-- Publisher: SIX Interbank Clearing Ltd (ISO 4217 Maintenance Agency)
-- Publication Date: 2026-09-17
-- Dataset Snapshot: https://raw.githubusercontent.com/unitsml/iso4217/main/data/list-one.yaml
-- Official SIX XML: https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml
-- Total ISO 4217 Entries: 178 (155 CURRENCY, 10 FUND, 4 PRECIOUS_METAL, 9 SPECIAL)
-- Note: XAD (Arab Accounting Dinar) is marked fund: true in SIX List One and is classified as FUND.
-- Safe to rerun (idempotent upsert). Preserves existing currency records and non-NULL symbols.

BEGIN;

INSERT INTO public.currencies
    (currency_code, currency_name, symbol, is_active, currency_type)
VALUES
    ('AED', 'UAE Dirham', 'د.إ', TRUE, 'CURRENCY'),
    ('AFN', 'Afghani', '؋', TRUE, 'CURRENCY'),
    ('ALL', 'Lek', NULL, TRUE, 'CURRENCY'),
    ('AMD', 'Armenian Dram', '֏', TRUE, 'CURRENCY'),
    ('AOA', 'Kwanza', NULL, TRUE, 'CURRENCY'),
    ('ARS', 'Argentine Peso', NULL, TRUE, 'CURRENCY'),
    ('AUD', 'Australian Dollar', 'A$', TRUE, 'CURRENCY'),
    ('AWG', 'Aruban Florin', NULL, TRUE, 'CURRENCY'),
    ('AZN', 'Azerbaijan Manat', '₼', TRUE, 'CURRENCY'),
    ('BAM', 'Convertible Mark', NULL, TRUE, 'CURRENCY'),
    ('BBD', 'Barbados Dollar', NULL, TRUE, 'CURRENCY'),
    ('BDT', 'Taka', '৳', TRUE, 'CURRENCY'),
    ('BHD', 'Bahraini Dinar', 'د.ب', TRUE, 'CURRENCY'),
    ('BIF', 'Burundi Franc', NULL, TRUE, 'CURRENCY'),
    ('BMD', 'Bermudian Dollar', NULL, TRUE, 'CURRENCY'),
    ('BND', 'Brunei Dollar', NULL, TRUE, 'CURRENCY'),
    ('BOB', 'Boliviano', NULL, TRUE, 'CURRENCY'),
    ('BOV', 'Mvdol', NULL, TRUE, 'FUND'),
    ('BRL', 'Brazilian Real', 'R$', TRUE, 'CURRENCY'),
    ('BSD', 'Bahamian Dollar', NULL, TRUE, 'CURRENCY'),
    ('BTN', 'Ngultrum', NULL, TRUE, 'CURRENCY'),
    ('BWP', 'Pula', NULL, TRUE, 'CURRENCY'),
    ('BYN', 'Belarusian Ruble', NULL, TRUE, 'CURRENCY'),
    ('BZD', 'Belize Dollar', NULL, TRUE, 'CURRENCY'),
    ('CAD', 'Canadian Dollar', 'C$', TRUE, 'CURRENCY'),
    ('CDF', 'Congolese Franc', NULL, TRUE, 'CURRENCY'),
    ('CHE', 'WIR Euro', NULL, TRUE, 'FUND'),
    ('CHF', 'Swiss Franc', 'CHF', TRUE, 'CURRENCY'),
    ('CHW', 'WIR Franc', NULL, TRUE, 'FUND'),
    ('CLF', 'Unidad de Fomento', NULL, TRUE, 'FUND'),
    ('CLP', 'Chilean Peso', '$', TRUE, 'CURRENCY'),
    ('CNY', 'Yuan Renminbi', '¥', TRUE, 'CURRENCY'),
    ('COP', 'Colombian Peso', '$', TRUE, 'CURRENCY'),
    ('COU', 'Unidad de Valor Real', NULL, TRUE, 'FUND'),
    ('CRC', 'Costa Rican Colon', '₡', TRUE, 'CURRENCY'),
    ('CUP', 'Cuban Peso', NULL, TRUE, 'CURRENCY'),
    ('CVE', 'Cabo Verde Escudo', NULL, TRUE, 'CURRENCY'),
    ('CZK', 'Czech Koruna', 'Kč', TRUE, 'CURRENCY'),
    ('DJF', 'Djibouti Franc', NULL, TRUE, 'CURRENCY'),
    ('DKK', 'Danish Krone', 'kr', TRUE, 'CURRENCY'),
    ('DOP', 'Dominican Peso', NULL, TRUE, 'CURRENCY'),
    ('DZD', 'Algerian Dinar', NULL, TRUE, 'CURRENCY'),
    ('EGP', 'Egyptian Pound', 'E£', TRUE, 'CURRENCY'),
    ('ERN', 'Nakfa', NULL, TRUE, 'CURRENCY'),
    ('ETB', 'Ethiopian Birr', NULL, TRUE, 'CURRENCY'),
    ('EUR', 'Euro', '€', TRUE, 'CURRENCY'),
    ('FJD', 'Fiji Dollar', NULL, TRUE, 'CURRENCY'),
    ('FKP', 'Falkland Islands Pound', NULL, TRUE, 'CURRENCY'),
    ('GBP', 'Pound Sterling', '£', TRUE, 'CURRENCY'),
    ('GEL', 'Lari', '₾', TRUE, 'CURRENCY'),
    ('GHS', 'Ghana Cedi', '₵', TRUE, 'CURRENCY'),
    ('GIP', 'Gibraltar Pound', NULL, TRUE, 'CURRENCY'),
    ('GMD', 'Dalasi', NULL, TRUE, 'CURRENCY'),
    ('GNF', 'Guinean Franc', NULL, TRUE, 'CURRENCY'),
    ('GTQ', 'Quetzal', NULL, TRUE, 'CURRENCY'),
    ('GYD', 'Guyana Dollar', NULL, TRUE, 'CURRENCY'),
    ('HKD', 'Hong Kong Dollar', 'HK$', TRUE, 'CURRENCY'),
    ('HNL', 'Lempira', NULL, TRUE, 'CURRENCY'),
    ('HTG', 'Gourde', NULL, TRUE, 'CURRENCY'),
    ('HUF', 'Forint', 'Ft', TRUE, 'CURRENCY'),
    ('IDR', 'Rupiah', 'Rp', TRUE, 'CURRENCY'),
    ('ILS', 'New Israeli Sheqel', '₪', TRUE, 'CURRENCY'),
    ('INR', 'Indian Rupee', '₹', TRUE, 'CURRENCY'),
    ('IQD', 'Iraqi Dinar', 'ع.د', TRUE, 'CURRENCY'),
    ('IRR', 'Iranian Rial', '﷼', TRUE, 'CURRENCY'),
    ('ISK', 'Iceland Krona', NULL, TRUE, 'CURRENCY'),
    ('JMD', 'Jamaican Dollar', NULL, TRUE, 'CURRENCY'),
    ('JOD', 'Jordanian Dinar', NULL, TRUE, 'CURRENCY'),
    ('JPY', 'Yen', '¥', TRUE, 'CURRENCY'),
    ('KES', 'Kenyan Shilling', 'KSh', TRUE, 'CURRENCY'),
    ('KGS', 'Som', NULL, TRUE, 'CURRENCY'),
    ('KHR', 'Riel', '៛', TRUE, 'CURRENCY'),
    ('KMF', 'Comorian Franc', NULL, TRUE, 'CURRENCY'),
    ('KPW', 'North Korean Won', NULL, TRUE, 'CURRENCY'),
    ('KRW', 'Won', '₩', TRUE, 'CURRENCY'),
    ('KWD', 'Kuwaiti Dinar', 'د.ك', TRUE, 'CURRENCY'),
    ('KYD', 'Cayman Islands Dollar', NULL, TRUE, 'CURRENCY'),
    ('KZT', 'Tenge', '₸', TRUE, 'CURRENCY'),
    ('LAK', 'Lao Kip', '₭', TRUE, 'CURRENCY'),
    ('LBP', 'Lebanese Pound', NULL, TRUE, 'CURRENCY'),
    ('LKR', 'Sri Lanka Rupee', 'Rs', TRUE, 'CURRENCY'),
    ('LRD', 'Liberian Dollar', NULL, TRUE, 'CURRENCY'),
    ('LSL', 'Loti', NULL, TRUE, 'CURRENCY'),
    ('LYD', 'Libyan Dinar', NULL, TRUE, 'CURRENCY'),
    ('MAD', 'Moroccan Dirham', 'د.م.', TRUE, 'CURRENCY'),
    ('MDL', 'Moldovan Leu', NULL, TRUE, 'CURRENCY'),
    ('MGA', 'Malagasy Ariary', NULL, TRUE, 'CURRENCY'),
    ('MKD', 'Denar', NULL, TRUE, 'CURRENCY'),
    ('MMK', 'Kyat', NULL, TRUE, 'CURRENCY'),
    ('MNT', 'Tugrik', '₮', TRUE, 'CURRENCY'),
    ('MOP', 'Pataca', NULL, TRUE, 'CURRENCY'),
    ('MRU', 'Ouguiya', NULL, TRUE, 'CURRENCY'),
    ('MUR', 'Mauritius Rupee', '₨', TRUE, 'CURRENCY'),
    ('MVR', 'Rufiyaa', NULL, TRUE, 'CURRENCY'),
    ('MWK', 'Malawi Kwacha', NULL, TRUE, 'CURRENCY'),
    ('MXN', 'Mexican Peso', '$', TRUE, 'CURRENCY'),
    ('MXV', 'Mexican Unidad de Inversion (UDI)', NULL, TRUE, 'FUND'),
    ('MYR', 'Malaysian Ringgit', 'RM', TRUE, 'CURRENCY'),
    ('MZN', 'Mozambique Metical', NULL, TRUE, 'CURRENCY'),
    ('NAD', 'Namibia Dollar', NULL, TRUE, 'CURRENCY'),
    ('NGN', 'Naira', '₦', TRUE, 'CURRENCY'),
    ('NIO', 'Cordoba Oro', NULL, TRUE, 'CURRENCY'),
    ('NOK', 'Norwegian Krone', 'kr', TRUE, 'CURRENCY'),
    ('NPR', 'Nepalese Rupee', 'रू', TRUE, 'CURRENCY'),
    ('NZD', 'New Zealand Dollar', 'NZ$', TRUE, 'CURRENCY'),
    ('OMR', 'Rial Omani', 'ر.ع.', TRUE, 'CURRENCY'),
    ('PAB', 'Balboa', NULL, TRUE, 'CURRENCY'),
    ('PEN', 'Sol', NULL, TRUE, 'CURRENCY'),
    ('PGK', 'Kina', NULL, TRUE, 'CURRENCY'),
    ('PHP', 'Philippine Peso', '₱', TRUE, 'CURRENCY'),
    ('PKR', 'Pakistan Rupee', '₨', TRUE, 'CURRENCY'),
    ('PLN', 'Zloty', 'zł', TRUE, 'CURRENCY'),
    ('PYG', 'Guarani', '₲', TRUE, 'CURRENCY'),
    ('QAR', 'Qatari Rial', 'ر.ق', TRUE, 'CURRENCY'),
    ('RON', 'Romanian Leu', NULL, TRUE, 'CURRENCY'),
    ('RSD', 'Serbian Dinar', NULL, TRUE, 'CURRENCY'),
    ('RUB', 'Russian Ruble', '₽', TRUE, 'CURRENCY'),
    ('RWF', 'Rwanda Franc', NULL, TRUE, 'CURRENCY'),
    ('SAR', 'Saudi Riyal', 'ر.س', TRUE, 'CURRENCY'),
    ('SBD', 'Solomon Islands Dollar', NULL, TRUE, 'CURRENCY'),
    ('SCR', 'Seychelles Rupee', NULL, TRUE, 'CURRENCY'),
    ('SDG', 'Sudanese Pound', NULL, TRUE, 'CURRENCY'),
    ('SEK', 'Swedish Krona', 'kr', TRUE, 'CURRENCY'),
    ('SGD', 'Singapore Dollar', 'S$', TRUE, 'CURRENCY'),
    ('SHP', 'Saint Helena Pound', NULL, TRUE, 'CURRENCY'),
    ('SLE', 'Leone', NULL, TRUE, 'CURRENCY'),
    ('SOS', 'Somali Shilling', NULL, TRUE, 'CURRENCY'),
    ('SRD', 'Surinam Dollar', NULL, TRUE, 'CURRENCY'),
    ('SSP', 'South Sudanese Pound', NULL, TRUE, 'CURRENCY'),
    ('STN', 'Dobra', NULL, TRUE, 'CURRENCY'),
    ('SVC', 'El Salvador Colon', NULL, TRUE, 'CURRENCY'),
    ('SYP', 'Syrian Pound', NULL, TRUE, 'CURRENCY'),
    ('SZL', 'Lilangeni', NULL, TRUE, 'CURRENCY'),
    ('THB', 'Baht', '฿', TRUE, 'CURRENCY'),
    ('TJS', 'Somoni', NULL, TRUE, 'CURRENCY'),
    ('TMT', 'Turkmenistan New Manat', NULL, TRUE, 'CURRENCY'),
    ('TND', 'Tunisian Dinar', NULL, TRUE, 'CURRENCY'),
    ('TOP', 'Pa’anga', NULL, TRUE, 'CURRENCY'),
    ('TRY', 'Turkish Lira', '₺', TRUE, 'CURRENCY'),
    ('TTD', 'Trinidad and Tobago Dollar', NULL, TRUE, 'CURRENCY'),
    ('TWD', 'New Taiwan Dollar', 'NT$', TRUE, 'CURRENCY'),
    ('TZS', 'Tanzanian Shilling', 'TSh', TRUE, 'CURRENCY'),
    ('UAH', 'Hryvnia', '₴', TRUE, 'CURRENCY'),
    ('UGX', 'Uganda Shilling', 'USh', TRUE, 'CURRENCY'),
    ('USD', 'US Dollar', '$', TRUE, 'CURRENCY'),
    ('USN', 'US Dollar (Next day)', NULL, TRUE, 'FUND'),
    ('UYI', 'Uruguay Peso en Unidades Indexadas (UI)', NULL, TRUE, 'FUND'),
    ('UYU', 'Peso Uruguayo', NULL, TRUE, 'CURRENCY'),
    ('UYW', 'Unidad Previsional', NULL, TRUE, 'FUND'),
    ('UZS', 'Uzbekistan Sum', NULL, TRUE, 'CURRENCY'),
    ('VED', 'Bolívar Soberano', NULL, TRUE, 'CURRENCY'),
    ('VES', 'Bolívar Soberano', NULL, TRUE, 'CURRENCY'),
    ('VND', 'Dong', '₫', TRUE, 'CURRENCY'),
    ('VUV', 'Vatu', NULL, TRUE, 'CURRENCY'),
    ('WST', 'Tala', NULL, TRUE, 'CURRENCY'),
    ('XAD', 'Arab Accounting Dinar', NULL, TRUE, 'FUND'),
    ('XAF', 'CFA Franc BEAC', 'FCFA', TRUE, 'CURRENCY'),
    ('XAG', 'Silver', NULL, TRUE, 'PRECIOUS_METAL'),
    ('XAU', 'Gold', NULL, TRUE, 'PRECIOUS_METAL'),
    ('XBA', 'Bond Markets Unit European Composite Unit (EURCO)', NULL, TRUE, 'SPECIAL'),
    ('XBB', 'Bond Markets Unit European Monetary Unit (E.M.U.-6)', NULL, TRUE, 'SPECIAL'),
    ('XBC', 'Bond Markets Unit European Unit of Account 9 (E.U.A.-9)', NULL, TRUE, 'SPECIAL'),
    ('XBD', 'Bond Markets Unit European Unit of Account 17 (E.U.A.-17)', NULL, TRUE, 'SPECIAL'),
    ('XCD', 'East Caribbean Dollar', NULL, TRUE, 'CURRENCY'),
    ('XCG', 'Caribbean Guilder', NULL, TRUE, 'CURRENCY'),
    ('XDR', 'SDR (Special Drawing Right)', NULL, TRUE, 'SPECIAL'),
    ('XOF', 'CFA Franc BCEAO', 'CFA', TRUE, 'CURRENCY'),
    ('XPD', 'Palladium', NULL, TRUE, 'PRECIOUS_METAL'),
    ('XPF', 'CFP Franc', NULL, TRUE, 'CURRENCY'),
    ('XPT', 'Platinum', NULL, TRUE, 'PRECIOUS_METAL'),
    ('XSU', 'Sucre', NULL, TRUE, 'SPECIAL'),
    ('XTS', 'Codes specifically reserved for testing purposes', NULL, TRUE, 'SPECIAL'),
    ('XUA', 'ADB Unit of Account', NULL, TRUE, 'SPECIAL'),
    ('XXX', 'The codes assigned for transactions where no currency is involved', NULL, TRUE, 'SPECIAL'),
    ('YER', 'Yemeni Rial', NULL, TRUE, 'CURRENCY'),
    ('ZAR', 'Rand', 'R', TRUE, 'CURRENCY'),
    ('ZMW', 'Zambian Kwacha', 'ZK', TRUE, 'CURRENCY'),
    ('ZWG', 'Zimbabwe Gold', NULL, TRUE, 'CURRENCY')
ON CONFLICT (currency_code)
DO UPDATE SET
    currency_name = EXCLUDED.currency_name,
    symbol = COALESCE(public.currencies.symbol, EXCLUDED.symbol),
    is_active = EXCLUDED.is_active,
    currency_type = EXCLUDED.currency_type;

COMMIT;

-- ============================================================================
-- Verification Queries (run manually after applying migration)
-- ============================================================================
--
-- 1. Total ISO codes inserted (expected: >= 178 total rows, and 178 active ISO codes):
-- SELECT COUNT(*) AS total_currencies,
--        COUNT(*) FILTER (WHERE is_active = TRUE) AS active_currencies
-- FROM public.currencies;
--
-- 2. Counts grouped by currency_type (expected for the 178 ISO 4217 List One codes:
--    CURRENCY = 155, FUND = 10, PRECIOUS_METAL = 4, SPECIAL = 9):
-- SELECT currency_type, COUNT(*) AS code_count
-- FROM public.currencies
-- GROUP BY currency_type
-- ORDER BY currency_type;
--
-- 3. Verify INR, USD, EUR, and GBP are present, active, and classified as CURRENCY:
-- SELECT currency_code, currency_name, symbol, is_active, currency_type
-- FROM public.currencies
-- WHERE currency_code IN ('INR', 'USD', 'EUR', 'GBP')
-- ORDER BY currency_code;
--
-- 4. Verify no duplicate currency codes exist (expected: 0 rows):
-- SELECT currency_code, COUNT(*) AS occurrences
-- FROM public.currencies
-- GROUP BY currency_code
-- HAVING COUNT(*) > 1;
