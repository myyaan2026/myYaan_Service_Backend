import pool from "../../../config/db.js";

/**
 * Fetch bank details for a service partner / service centre.
 */
export const getPartnerBankDetails = async ({ serviceCenterId }) => {
    const result = await pool.query(
        `SELECT bank_detail_id AS "bankDetailId",
                service_center_id AS "serviceCenterId",
                user_id AS "userId",
                account_holder_name AS "accountHolderName",
                account_number AS "accountNumber",
                bank_name AS "bankName",
                ifsc_code AS "ifscCode",
                is_verified AS "isVerified",
                created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM service_partner_bank_details
         WHERE service_center_id = $1`,
        [serviceCenterId]
    );

    if (!result.rowCount) {
        return {
            isBankDetailsAdded: false,
            bankDetails: null,
        };
    }

    const row = result.rows[0];
    const maskedAccountNumber = row.accountNumber.length > 4
        ? "*".repeat(row.accountNumber.length - 4) + row.accountNumber.slice(-4)
        : row.accountNumber;

    return {
        isBankDetailsAdded: true,
        bankDetails: {
            ...row,
            maskedAccountNumber,
        },
    };
};

/**
 * Register bank details for the first time.
 * Once saved, editing is explicitly prevented.
 */
export const addPartnerBankDetails = async ({
    userId,
    serviceCenterId,
    accountHolderName,
    accountNumber,
    confirmAccountNumber,
    bankName,
    ifscCode,
}) => {
    // 1. Check if bank details are already registered for this service centre
    const existing = await pool.query(
        `SELECT bank_detail_id FROM service_partner_bank_details WHERE service_center_id = $1`,
        [serviceCenterId]
    );

    if (existing.rowCount > 0) {
        const error = new Error("Bank details are already registered and cannot be edited. Please contact support for any modifications.");
        error.statusCode = 400;
        throw error;
    }

    // 2. Validate inputs
    const cleanAccountHolder = String(accountHolderName || "").trim();
    const cleanAccountNum = String(accountNumber || "").trim();
    const cleanConfirmNum = String(confirmAccountNumber || "").trim();
    const cleanBankName = String(bankName || "").trim();
    const cleanIfsc = String(ifscCode || "").trim().toUpperCase();

    if (!cleanAccountHolder) {
        const error = new Error("Account holder name is required");
        error.statusCode = 400;
        throw error;
    }

    if (!cleanAccountNum) {
        const error = new Error("Account number is required");
        error.statusCode = 400;
        throw error;
    }

    if (cleanAccountNum !== cleanConfirmNum) {
        const error = new Error("Account number and confirm account number do not match");
        error.statusCode = 400;
        throw error;
    }

    if (!cleanBankName) {
        const error = new Error("Bank name is required");
        error.statusCode = 400;
        throw error;
    }

    const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    if (!ifscRegex.test(cleanIfsc)) {
        const error = new Error("Invalid IFSC code format (e.g. HDFC0001234)");
        error.statusCode = 400;
        throw error;
    }

    // 3. Insert record
    const result = await pool.query(
        `INSERT INTO service_partner_bank_details
            (service_center_id, user_id, account_holder_name, account_number, bank_name, ifsc_code)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING bank_detail_id AS "bankDetailId",
                   service_center_id AS "serviceCenterId",
                   user_id AS "userId",
                   account_holder_name AS "accountHolderName",
                   account_number AS "accountNumber",
                   bank_name AS "bankName",
                   ifsc_code AS "ifscCode",
                   is_verified AS "isVerified",
                   created_at AS "createdAt"`,
        [serviceCenterId, userId, cleanAccountHolder, cleanAccountNum, cleanBankName, cleanIfsc]
    );

    return result.rows[0];
};
