
-- WORKSPHERE
-- Migration 012: Currency type classification

BEGIN;

ALTER TABLE public.currencies
ADD COLUMN IF NOT EXISTS currency_type TEXT
NOT NULL DEFAULT 'CURRENCY';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'currencies_currency_type_check'
          AND conrelid = 'public.currencies'::regclass
    ) THEN
        ALTER TABLE public.currencies
        ADD CONSTRAINT currencies_currency_type_check
        CHECK (
            currency_type IN (
                'CURRENCY',
                'FUND',
                'PRECIOUS_METAL',
                'SPECIAL'
            )
        );
    END IF;
END $$;

COMMIT;
