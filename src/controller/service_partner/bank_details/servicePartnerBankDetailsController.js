import {
    getPartnerBankDetails,
    addPartnerBankDetails,
} from "../../../models/service_partner/bank_details/servicePartnerBankDetailsModel.js";
import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export const getBankDetails = async (req, res, next) => {
    let serviceCenterId = positiveId(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete profile first.");
    }

    try {
        const data = await getPartnerBankDetails({ serviceCenterId });
        return sendResponse(res, 200, "Bank details fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

export const postBankDetails = async (req, res, next) => {
    let serviceCenterId = positiveId(req.body.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete profile first.");
    }

    const {
        accountHolderName,
        userName,
        accountNumber,
        confirmAccountNumber,
        bankName,
        ifscCode,
    } = req.body;

    // Accept either accountHolderName or userName
    const holderName = accountHolderName || userName;

    try {
        const result = await addPartnerBankDetails({
            userId: req.auth.userId,
            serviceCenterId,
            accountHolderName: holderName,
            accountNumber,
            confirmAccountNumber,
            bankName,
            ifscCode,
        });

        return sendResponse(res, 201, "Bank details saved successfully", result);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};
