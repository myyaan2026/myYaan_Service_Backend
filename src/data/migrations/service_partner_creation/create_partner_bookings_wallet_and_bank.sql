-- Migration: Support for Partner Bookings Lifecycle, Extra Charges, Bank Details, Wallet, and Settlements

-- 1. Enhance service_bookings for extra charges, actual payment amounts, and service timing
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS extra_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS extra_amount_reason TEXT;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS due_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS service_started_at TIMESTAMPTZ;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS service_completed_at TIMESTAMPTZ;

-- Update constraints on payment_mode and payment_status to support CASH, ONLINE, SPLIT, PARTIALLY_PAID, CASH_COLLECTED
ALTER TABLE service_bookings DROP CONSTRAINT IF EXISTS service_bookings_payment_mode_check;
ALTER TABLE service_bookings ADD CONSTRAINT service_bookings_payment_mode_check
    CHECK (payment_mode IN ('PAY_NOW', 'PAY_LATER', 'ONLINE', 'CASH', 'SPLIT'));

ALTER TABLE service_bookings DROP CONSTRAINT IF EXISTS service_bookings_payment_status_check;
ALTER TABLE service_bookings ADD CONSTRAINT service_bookings_payment_status_check
    CHECK (payment_status IN ('PENDING', 'PARTIALLY_PAID', 'PAID', 'CASH_COLLECTED', 'FAILED', 'REFUNDED'));

-- Initialize paid_amount and due_amount for existing records
UPDATE service_bookings
SET paid_amount = COALESCE(final_amount, 0.00), due_amount = 0.00
WHERE payment_status = 'PAID' AND paid_amount = 0.00;

UPDATE service_bookings
SET paid_amount = 0.00, due_amount = COALESCE(final_amount, 0.00)
WHERE payment_status = 'PENDING' AND due_amount = 0.00;

-- 2. Partner Bank Details (immutable once set)
CREATE TABLE IF NOT EXISTS service_partner_bank_details (
    bank_detail_id BIGSERIAL PRIMARY KEY,
    service_center_id BIGINT NOT NULL UNIQUE REFERENCES service_centers(service_center_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    account_holder_name VARCHAR(150) NOT NULL,
    account_number VARCHAR(30) NOT NULL,
    bank_name VARCHAR(150) NOT NULL,
    ifsc_code VARCHAR(20) NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS service_partner_bank_details_user_id_idx
    ON service_partner_bank_details(user_id);

-- 3. Partner Wallet
CREATE TABLE IF NOT EXISTS partner_wallets (
    wallet_id BIGSERIAL PRIMARY KEY,
    service_center_id BIGINT NOT NULL UNIQUE REFERENCES service_centers(service_center_id) ON DELETE CASCADE,
    balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0),
    total_earned NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (total_earned >= 0),
    total_settled NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (total_settled >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Initialize wallets for existing service centres
INSERT INTO partner_wallets (service_center_id)
SELECT service_center_id FROM service_centers
ON CONFLICT (service_center_id) DO NOTHING;

-- 4. Partner Wallet Transactions with Tags
CREATE TABLE IF NOT EXISTS partner_wallet_transactions (
    transaction_id BIGSERIAL PRIMARY KEY,
    wallet_id BIGINT NOT NULL REFERENCES partner_wallets(wallet_id) ON DELETE CASCADE,
    service_center_id BIGINT NOT NULL REFERENCES service_centers(service_center_id) ON DELETE CASCADE,
    booking_id BIGINT REFERENCES service_bookings(booking_id) ON DELETE SET NULL,
    transaction_type VARCHAR(20) NOT NULL CHECK (transaction_type IN ('CREDIT', 'DEBIT')),
    amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
    opening_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    closing_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    tag VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS partner_wallet_tx_service_center_idx
    ON partner_wallet_transactions(service_center_id, created_at DESC);
CREATE INDEX IF NOT EXISTS partner_wallet_tx_tag_idx
    ON partner_wallet_transactions(service_center_id, tag);

-- 5. Partner Daily Settlements
CREATE TABLE IF NOT EXISTS partner_settlements (
    settlement_id BIGSERIAL PRIMARY KEY,
    service_center_id BIGINT NOT NULL REFERENCES service_centers(service_center_id) ON DELETE CASCADE,
    bank_detail_id BIGINT REFERENCES service_partner_bank_details(bank_detail_id) ON DELETE SET NULL,
    wallet_id BIGINT REFERENCES partner_wallets(wallet_id) ON DELETE SET NULL,
    amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
    settlement_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS' CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
    transaction_reference VARCHAR(100),
    remarks TEXT,
    settled_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS partner_settlements_service_center_idx
    ON partner_settlements(service_center_id, created_at DESC);
