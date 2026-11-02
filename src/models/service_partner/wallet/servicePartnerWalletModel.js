import pool from "../../../config/db.js";

const DEFAULT_TAGS = [
    "SERVICE_EARNING",
    "EXTRA_CHARGE_EARNING",
    "PLATFORM_COMMISSION",
    "BANK_SETTLEMENT",
];

/**
 * Ensures wallet exists for a given service center and returns it.
 */
export const getOrCreatePartnerWallet = async (serviceCenterId, dbClient = null) => {
    const client = dbClient || pool;
    await client.query(
        `INSERT INTO partner_wallets (service_center_id)
         VALUES ($1)
         ON CONFLICT (service_center_id) DO NOTHING`,
        [serviceCenterId]
    );

    const result = await client.query(
        `SELECT wallet_id AS "walletId",
                service_center_id AS "serviceCenterId",
                balance,
                total_earned AS "totalEarned",
                total_settled AS "totalSettled",
                created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM partner_wallets
         WHERE service_center_id = $1`,
        [serviceCenterId]
    );

    return result.rows[0];
};

/**
 * Fetch wallet summary including bank details and next settlement information.
 */
export const getPartnerWalletDetails = async ({ serviceCenterId }) => {
    const wallet = await getOrCreatePartnerWallet(serviceCenterId);

    // Get linked bank details
    const bankResult = await pool.query(
        `SELECT bank_detail_id AS "bankDetailId",
                account_holder_name AS "accountHolderName",
                account_number AS "accountNumber",
                bank_name AS "bankName",
                ifsc_code AS "ifscCode",
                is_verified AS "isVerified"
         FROM service_partner_bank_details
         WHERE service_center_id = $1`,
        [serviceCenterId]
    );

    let bankInfo = null;
    if (bankResult.rowCount) {
        const b = bankResult.rows[0];
        const masked = b.accountNumber.length > 4
            ? "*".repeat(b.accountNumber.length - 4) + b.accountNumber.slice(-4)
            : b.accountNumber;
        bankInfo = {
            isBankDetailsAdded: true,
            bankDetailId: b.bankDetailId,
            accountHolderName: b.accountHolderName,
            bankName: b.bankName,
            ifscCode: b.ifscCode,
            accountNumberMasked: masked,
            isVerified: b.isVerified,
        };
    } else {
        bankInfo = {
            isBankDetailsAdded: false,
            message: "No bank account registered. Daily settlement requires bank details.",
        };
    }

    // Last settlement record
    const lastSettlementResult = await pool.query(
        `SELECT settlement_id AS "settlementId",
                amount,
                status,
                settled_at AS "settledAt"
         FROM partner_settlements
         WHERE service_center_id = $1 AND status = 'SUCCESS'
         ORDER BY settled_at DESC
         LIMIT 1`,
        [serviceCenterId]
    );

    const balanceNum = Number(wallet.balance);

    // Calculate detailed earnings breakdown from wallet transactions and cash payments
    const breakdownRes = await pool.query(
        `SELECT
            COALESCE(SUM(CASE WHEN transaction_type = 'CREDIT' THEN amount ELSE 0 END), 0)::numeric AS total_credited,
            COALESCE(SUM(CASE WHEN transaction_type = 'DEBIT' AND tag = 'PLATFORM_COMMISSION' THEN amount ELSE 0 END), 0)::numeric AS total_commission_debited,
            COALESCE(SUM(CASE WHEN transaction_type = 'DEBIT' AND tag = 'MIDNIGHT_SETTLEMENT' THEN amount ELSE 0 END), 0)::numeric AS total_settled_to_bank
         FROM partner_wallet_transactions
         WHERE service_center_id = $1`,
        [serviceCenterId]
    );

    const cashRes = await pool.query(
        `SELECT COALESCE(SUM(bp.amount), 0)::numeric AS total_cash_collected
         FROM booking_payments bp
         JOIN service_bookings sb ON sb.booking_id = bp.booking_id
         WHERE sb.service_center_id = $1 AND bp.gateway = 'CASH' AND bp.status = 'PAID'`,
        [serviceCenterId]
    );

    const totalCredited = Number(breakdownRes.rows[0]?.total_credited || 0);
    const totalCommissionDebited = Number(breakdownRes.rows[0]?.total_commission_debited || 0);
    const totalSettledToBank = Number(breakdownRes.rows[0]?.total_settled_to_bank || 0);
    const totalCashCollected = Number(cashRes.rows[0]?.total_cash_collected || 0);

    const earningsBreakdown = {
        totalOnlineEarningsCredited: totalCredited,
        totalCashCollectedInHand: totalCashCollected,
        totalPlatformCommissionDeducted: totalCommissionDebited,
        totalSettledToBank,
        currentWalletBalance: balanceNum,
        netPartnerEarnings: Number((totalCredited + totalCashCollected - totalCommissionDebited).toFixed(2)),
    };

    return {
        walletId: Number(wallet.walletId),
        balance: balanceNum,
        balanceStatus: balanceNum >= 0 ? "PAYOUT_ELIGIBLE" : "NEGATIVE_COMMISSION_DUE",
        negativeDueAmount: balanceNum < 0 ? Math.abs(balanceNum) : 0,
        totalEarned: Number(wallet.totalEarned),
        totalSettled: Number(wallet.totalSettled),
        earningsBreakdown,
        bankDetails: bankInfo,
        lastSettlement: lastSettlementResult.rowCount ? {
            ...lastSettlementResult.rows[0],
            amount: Number(lastSettlementResult.rows[0].amount),
        } : null,
        nextSettlementSchedule: "Every day at 12:00 AM (Midnight) for positive balance",
    };
};

/**
 * Fetch paginated wallet transactions with tag/type filters.
 */
export const getPartnerWalletTransactions = async ({
    serviceCenterId,
    tag = null,
    type = null,
    page = 1,
    limit = 20,
}) => {
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const conditions = ["pwt.service_center_id = $1"];
    const params = [serviceCenterId];

    if (tag) {
        params.push(tag.trim().toUpperCase());
        conditions.push(`pwt.tag = $${params.length}`);
    }

    if (type) {
        params.push(type.trim().toUpperCase());
        conditions.push(`pwt.transaction_type = $${params.length}`);
    }

    const whereClause = conditions.join(" AND ");

    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM partner_wallet_transactions pwt
         WHERE ${whereClause}`,
        params
    );
    const total = countResult.rows[0]?.total || 0;

    const queryParams = [...params, limitNum, offset];
    const dataResult = await pool.query(
        `SELECT pwt.transaction_id AS "transactionId",
                pwt.wallet_id AS "walletId",
                pwt.service_center_id AS "serviceCenterId",
                pwt.booking_id AS "bookingId",
                sb.booking_number AS "bookingNumber",
                pwt.transaction_type AS "transactionType",
                pwt.amount,
                pwt.opening_balance AS "openingBalance",
                pwt.closing_balance AS "closingBalance",
                pwt.tag,
                pwt.description,
                pwt.created_at AS "createdAt"
         FROM partner_wallet_transactions pwt
         LEFT JOIN service_bookings sb ON sb.booking_id = pwt.booking_id
         WHERE ${whereClause}
         ORDER BY pwt.created_at DESC, pwt.transaction_id DESC
         LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`,
        queryParams
    );

    return {
        transactions: dataResult.rows.map(t => ({
            ...t,
            transactionId: Number(t.transactionId),
            amount: Number(t.amount),
            openingBalance: Number(t.openingBalance),
            closingBalance: Number(t.closingBalance),
        })),
        availableTags: DEFAULT_TAGS,
        pagination: {
            page: pageNum,
            limit: limitNum,
            total,
            totalPages: Math.ceil(total / limitNum) || 1,
        },
    };
};

/**
 * Credits the partner's wallet (e.g. online booking payment received).
 */
export const creditPartnerWallet = async ({
    serviceCenterId,
    bookingId = null,
    amount,
    tag = "SERVICE_EARNING",
    description,
    client = null,
}) => {
    const isExternalClient = Boolean(client);
    const dbClient = client || await pool.connect();

    try {
        if (!isExternalClient) await dbClient.query("BEGIN");

        // Ensure wallet exists and lock row
        await dbClient.query(
            `INSERT INTO partner_wallets (service_center_id)
             VALUES ($1)
             ON CONFLICT (service_center_id) DO NOTHING`,
            [serviceCenterId]
        );

        const walletLock = await dbClient.query(
            `SELECT wallet_id, balance, total_earned
             FROM partner_wallets
             WHERE service_center_id = $1
             FOR UPDATE`,
            [serviceCenterId]
        );

        const wallet = walletLock.rows[0];
        const numAmount = Number(amount);
        const openingBalance = Number(wallet.balance);
        const closingBalance = Number((openingBalance + numAmount).toFixed(2));
        const newTotalEarned = Number((Number(wallet.total_earned) + numAmount).toFixed(2));

        // Insert transaction record
        const txResult = await dbClient.query(
            `INSERT INTO partner_wallet_transactions
                (wallet_id, service_center_id, booking_id, transaction_type,
                 amount, opening_balance, closing_balance, tag, description)
             VALUES ($1, $2, $3, 'CREDIT', $4, $5, $6, $7, $8)
             RETURNING transaction_id AS "transactionId",
                       amount, tag, description, created_at AS "createdAt"`,
            [
                wallet.wallet_id,
                serviceCenterId,
                bookingId,
                numAmount,
                openingBalance,
                closingBalance,
                tag,
                description || `Credit of ₹${numAmount.toFixed(2)} to wallet`,
            ]
        );

        // Update wallet balance
        await dbClient.query(
            `UPDATE partner_wallets
             SET balance = $1,
                 total_earned = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE wallet_id = $3`,
            [closingBalance, newTotalEarned, wallet.wallet_id]
        );

        if (!isExternalClient) await dbClient.query("COMMIT");
        return txResult.rows[0];
    } catch (err) {
        if (!isExternalClient) await dbClient.query("ROLLBACK");
        throw err;
    } finally {
        if (!isExternalClient) dbClient.release();
    }
};

/**
 * Debits the partner's wallet.
 */
export const debitPartnerWallet = async ({
    serviceCenterId,
    bookingId = null,
    amount,
    tag = "PLATFORM_COMMISSION",
    description,
    allowNegative = true,
    client = null,
}) => {
    const isExternalClient = Boolean(client);
    const dbClient = client || await pool.connect();

    try {
        if (!isExternalClient) await dbClient.query("BEGIN");

        const walletLock = await dbClient.query(
            `SELECT wallet_id, balance
             FROM partner_wallets
             WHERE service_center_id = $1
             FOR UPDATE`,
            [serviceCenterId]
        );

        if (!walletLock.rowCount) {
            throw new Error("Wallet not found for service centre");
        }

        const wallet = walletLock.rows[0];
        const numAmount = Number(amount);
        const openingBalance = Number(wallet.balance);
        if (!allowNegative && openingBalance < numAmount) {
            throw new Error(`Insufficient wallet balance (₹${openingBalance}) for debit (₹${numAmount})`);
        }

        const closingBalance = Number((openingBalance - numAmount).toFixed(2));

        const txResult = await dbClient.query(
            `INSERT INTO partner_wallet_transactions
                (wallet_id, service_center_id, booking_id, transaction_type,
                 amount, opening_balance, closing_balance, tag, description)
             VALUES ($1, $2, $3, 'DEBIT', $4, $5, $6, $7, $8)
             RETURNING transaction_id AS "transactionId",
                       amount, tag, description, created_at AS "createdAt"`,
            [
                wallet.wallet_id,
                serviceCenterId,
                bookingId,
                numAmount,
                openingBalance,
                closingBalance,
                tag,
                description || `Debit of ₹${numAmount.toFixed(2)} from wallet`,
            ]
        );

        await dbClient.query(
            `UPDATE partner_wallets
             SET balance = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE wallet_id = $2`,
            [closingBalance, wallet.wallet_id]
        );

        if (!isExternalClient) await dbClient.query("COMMIT");
        return txResult.rows[0];
    } catch (err) {
        if (!isExternalClient) await dbClient.query("ROLLBACK");
        throw err;
    } finally {
        if (!isExternalClient) dbClient.release();
    }
};

/**
 * Settles a single partner's wallet balance into their registered bank account.
 */
export const settleSinglePartnerWallet = async (serviceCenterId) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const walletLock = await client.query(
            `SELECT wallet_id, balance, total_settled
             FROM partner_wallets
             WHERE service_center_id = $1
             FOR UPDATE`,
            [serviceCenterId]
        );

        if (!walletLock.rowCount) {
            await client.query("ROLLBACK");
            return { skipped: true, reason: "Wallet not found" };
        }

        const wallet = walletLock.rows[0];
        const balance = Number(wallet.balance);
        if (balance <= 0) {
            await client.query("ROLLBACK");
            return { skipped: true, reason: "Wallet balance is zero", balance: 0 };
        }

        // Check bank details
        const bankResult = await client.query(
            `SELECT bank_detail_id, bank_name, account_number, ifsc_code, account_holder_name
             FROM service_partner_bank_details
             WHERE service_center_id = $1`,
            [serviceCenterId]
        );

        if (!bankResult.rowCount) {
            await client.query("ROLLBACK");
            return {
                skipped: true,
                reason: "Bank details not registered. Balance retained in wallet.",
                balance,
            };
        }

        const bank = bankResult.rows[0];
        const openingBalance = balance;
        const closingBalance = 0.00;
        const newTotalSettled = Number((Number(wallet.total_settled) + balance).toFixed(2));
        const txnRef = `SETTLE_${Date.now()}_${serviceCenterId}`;
        const maskedAcc = bank.account_number.length > 4 ? `****${bank.account_number.slice(-4)}` : bank.account_number;

        // 1. Insert DEBIT transaction into wallet transactions
        await client.query(
            `INSERT INTO partner_wallet_transactions
                (wallet_id, service_center_id, transaction_type, amount,
                 opening_balance, closing_balance, tag, description)
             VALUES ($1, $2, 'DEBIT', $3, $4, $5, 'BANK_SETTLEMENT', $6)`,
            [
                wallet.wallet_id,
                serviceCenterId,
                balance,
                openingBalance,
                closingBalance,
                `Midnight daily settlement to ${bank.bank_name} (${maskedAcc})`,
            ]
        );

        // 2. Insert settlement record
        const settlementResult = await client.query(
            `INSERT INTO partner_settlements
                (service_center_id, bank_detail_id, wallet_id, amount, settlement_date,
                 status, transaction_reference, remarks, settled_at)
             VALUES ($1, $2, $3, $4, CURRENT_DATE, 'SUCCESS', $5, $6, CURRENT_TIMESTAMP)
             RETURNING settlement_id AS "settlementId",
                       amount, status, transaction_reference AS "transactionReference",
                       settled_at AS "settledAt"`,
            [
                serviceCenterId,
                bank.bank_detail_id,
                wallet.wallet_id,
                balance,
                txnRef,
                `Settled to ${bank.bank_name} A/C ${maskedAcc}`,
            ]
        );

        // 3. Reset wallet balance to 0 and update total settled
        await client.query(
            `UPDATE partner_wallets
             SET balance = 0.00,
                 total_settled = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE wallet_id = $2`,
            [newTotalSettled, wallet.wallet_id]
        );

        await client.query("COMMIT");

        return {
            success: true,
            serviceCenterId,
            settledAmount: balance,
            settlement: settlementResult.rows[0],
        };
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
};

/**
 * Runs the midnight batch settlement for all service centres with balance > 0.
 */
export const settleAllWallets = async () => {
    console.log(`[Midnight Settlement] Starting daily batch settlement at ${new Date().toISOString()}`);

    const eligibleResult = await pool.query(
        `SELECT pw.service_center_id, pw.balance, sc.service_center_name
         FROM partner_wallets pw
         JOIN service_centers sc ON sc.service_center_id = pw.service_center_id
         WHERE pw.balance > 0`
    );

    const eligibleCenters = eligibleResult.rows;
    console.log(`[Midnight Settlement] Found ${eligibleCenters.length} centre(s) with positive balance.`);

    const results = [];
    for (const center of eligibleCenters) {
        try {
            const outcome = await settleSinglePartnerWallet(center.service_center_id);
            results.push({
                serviceCenterId: center.service_center_id,
                serviceCenterName: center.service_center_name,
                ...outcome,
            });
            console.log(`[Midnight Settlement] Centre ${center.service_center_name} (ID: ${center.service_center_id}):`, outcome);
        } catch (err) {
            console.error(`[Midnight Settlement] Error settling centre ID ${center.service_center_id}:`, err);
            results.push({
                serviceCenterId: center.service_center_id,
                serviceCenterName: center.service_center_name,
                success: false,
                error: err.message,
            });
        }
    }

    console.log(`[Midnight Settlement] Completed batch settlement. Processed ${results.length} wallets.`);
    return results;
};
