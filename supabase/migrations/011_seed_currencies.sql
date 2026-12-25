
-- WORKSPHERE
-- Migration 011: Initial currency reference data
-- Source standard: ISO 4217
-- Safe to execute more than once.

BEGIN;

INSERT INTO public.currencies
    (currency_code, currency_name, symbol, is_active)
VALUES
    ('AED', 'UAE Dirham', 'د.إ', TRUE),
    ('AFN', 'Afghan Afghani', '؋', TRUE),
    ('AUD', 'Australian Dollar', 'A$', TRUE),
    ('BDT', 'Bangladeshi Taka', '৳', TRUE),
    ('BHD', 'Bahraini Dinar', 'د.ب', TRUE),
    ('BRL', 'Brazilian Real', 'R$', TRUE),
    ('CAD', 'Canadian Dollar', 'C$', TRUE),
    ('CHF', 'Swiss Franc', 'CHF', TRUE),
    ('CLP', 'Chilean Peso', '$', TRUE),
    ('CNY', 'Chinese Yuan Renminbi', '¥', TRUE),
    ('COP', 'Colombian Peso', '$', TRUE),
    ('CZK', 'Czech Koruna', 'Kč', TRUE),
    ('DKK', 'Danish Krone', 'kr', TRUE),
    ('EGP', 'Egyptian Pound', 'E£', TRUE),
    ('EUR', 'Euro', '€', TRUE),
    ('GBP', 'Pound Sterling', '£', TRUE),
    ('GHS', 'Ghanaian Cedi', '₵', TRUE),
    ('HKD', 'Hong Kong Dollar', 'HK$', TRUE),
    ('HUF', 'Hungarian Forint', 'Ft', TRUE),
    ('IDR', 'Indonesian Rupiah', 'Rp', TRUE),
    ('ILS', 'Israeli New Shekel', '₪', TRUE),
    ('INR', 'Indian Rupee', '₹', TRUE),
    ('IQD', 'Iraqi Dinar', 'ع.د', TRUE),
    ('IRR', 'Iranian Rial', '﷼', TRUE),
    ('JPY', 'Japanese Yen', '¥', TRUE),
    ('KES', 'Kenyan Shilling', 'KSh', TRUE),
    ('KRW', 'South Korean Won', '₩', TRUE),
    ('KWD', 'Kuwaiti Dinar', 'د.ك', TRUE),
    ('LKR', 'Sri Lankan Rupee', 'Rs', TRUE),
    ('MAD', 'Moroccan Dirham', 'د.م.', TRUE),
    ('MUR', 'Mauritian Rupee', '₨', TRUE),
    ('MXN', 'Mexican Peso', '$', TRUE),
    ('MYR', 'Malaysian Ringgit', 'RM', TRUE),
    ('NGN', 'Nigerian Naira', '₦', TRUE),
    ('NOK', 'Norwegian Krone', 'kr', TRUE),
    ('NPR', 'Nepalese Rupee', 'रू', TRUE),
    ('NZD', 'New Zealand Dollar', 'NZ$', TRUE),
    ('OMR', 'Omani Rial', 'ر.ع.', TRUE),
    ('PHP', 'Philippine Peso', '₱', TRUE),
    ('PKR', 'Pakistani Rupee', '₨', TRUE),
    ('PLN', 'Polish Zloty', 'zł', TRUE),
    ('QAR', 'Qatari Riyal', 'ر.ق', TRUE),
    ('RUB', 'Russian Ruble', '₽', TRUE),
    ('SAR', 'Saudi Riyal', 'ر.س', TRUE),
    ('SEK', 'Swedish Krona', 'kr', TRUE),
    ('SGD', 'Singapore Dollar', 'S$', TRUE),
    ('THB', 'Thai Baht', '฿', TRUE),
    ('TRY', 'Turkish Lira', '₺', TRUE),
    ('TWD', 'New Taiwan Dollar', 'NT$', TRUE),
    ('TZS', 'Tanzanian Shilling', 'TSh', TRUE),
    ('UAH', 'Ukrainian Hryvnia', '₴', TRUE),
    ('UGX', 'Ugandan Shilling', 'USh', TRUE),
    ('USD', 'United States Dollar', '$', TRUE),
    ('VND', 'Vietnamese Dong', '₫', TRUE),
    ('XAF', 'Central African CFA Franc', 'FCFA', TRUE),
    ('XOF', 'West African CFA Franc', 'CFA', TRUE),
    ('ZAR', 'South African Rand', 'R', TRUE),
    ('ZMW', 'Zambian Kwacha', 'ZK', TRUE)
ON CONFLICT (currency_code)
DO UPDATE SET
    currency_name = EXCLUDED.currency_name,
    symbol = EXCLUDED.symbol,
    is_active = EXCLUDED.is_active;

COMMIT;
