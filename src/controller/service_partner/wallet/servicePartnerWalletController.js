import {
    getPartnerWalletDetails,
    getPartnerWalletTransactions,
    settleSinglePartnerWallet,
    settleAllWallets,
} from "../../../models/service_partner/wallet/servicePartnerWalletModel.js";
import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export const getWallet = async (req, res, next) => {
    let serviceCenterId = positiveId(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete profile first.");
    }

    try {
        const data = await getPartnerWalletDetails({ serviceCenterId });
        return sendResponse(res, 200, "Wallet details fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

export const getWalletTransactions = async (req, res, next) => {
    let serviceCenterId = positiveId(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete profile first.");
    }

    const { tag, type, page = 1, limit = 20 } = req.query;

    try {
        const data = await getPartnerWalletTransactions({
            serviceCenterId,
            tag,
            type,
            page,
            limit,
        });
        return sendResponse(res, 200, "Wallet transactions fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

export const triggerManualSettlement = async (req, res, next) => {
    let serviceCenterId = positiveId(req.body?.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete profile first.");
    }

    try {
        const result = await settleSinglePartnerWallet(serviceCenterId);
        return sendResponse(res, 200, "Settlement processed", result);
    } catch (error) {
        return next(error);
    }
};

/**
 * Endpoint for automated cron trigger (Vercel Cron / external scheduler)
 * GET or POST /api/cron/midnight-settlement
 */
export const triggerMidnightSettlementCron = async (req, res, next) => {
    // Optional CRON_SECRET check if configured
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
        const authHeader = req.headers.authorization;
        if (authHeader !== `Bearer ${cronSecret}`) {
            return sendResponse(res, 401, "Unauthorized cron execution");
        }
    }

    try {
        const result = await settleAllWallets();
        return sendResponse(res, 200, "Automated midnight settlement executed successfully", result);
    } catch (error) {
        return next(error);
    }
};
