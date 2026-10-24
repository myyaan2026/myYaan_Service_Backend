-- Migration: Allow negative balance on partner_wallets for cash commission deductions
-- When a partner collects 100% cash from the customer, the platform commission is debited
-- from their wallet, which can transition the wallet balance into a negative balance.

ALTER TABLE partner_wallets DROP CONSTRAINT IF EXISTS partner_wallets_balance_check;

