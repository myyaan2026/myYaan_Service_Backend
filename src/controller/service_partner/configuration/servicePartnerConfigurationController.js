import { getServiceConfiguration, saveServiceConfiguration } from "../../../models/service_partner/configuration/servicePartnerConfigurationModel.js";
import { sendResponse } from "../../../utils/response.js";

const id = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const ids = (value) => [...new Set(Array.isArray(value) ? value.map(id) : [])];

export const getMyServiceConfiguration = async (req, res, next) => {
    const serviceCenterId = id(req.query.serviceCenterId);
    const serviceId = id(req.query.serviceId);
    if (!serviceCenterId || !serviceId) return sendResponse(res, 400, "serviceCenterId and serviceId are required");
    try {
        const data = await getServiceConfiguration({ userId: req.auth.userId, serviceCenterId, serviceId });
        return data ? sendResponse(res, 200, "Service configuration fetched successfully", data) : sendResponse(res, 404, "Service centre or selected service not found");
    } catch (error) { return next(error); }
};

export const updateMyServiceConfiguration = async (req, res, next) => {
    const serviceCenterId = id(req.body.serviceCenterId);
    const serviceId = id(req.body.serviceId);
    const subServiceIds = ids(req.body.subServiceIds);
    if (!serviceCenterId || !serviceId || !subServiceIds.length || subServiceIds.some((value) => !value)) {
        return sendResponse(res, 400, "Provide serviceCenterId, serviceId and at least one valid subServiceId");
    }
    try {
        const result = await saveServiceConfiguration({ userId: req.auth.userId, serviceCenterId, serviceId, subServiceIds });
        if (result === "center_or_service_not_found") return sendResponse(res, 404, "Service centre or selected service not found");
        if (result === "invalid_sub_services") return sendResponse(res, 400, "One or more sub-services are invalid for this service");
        return sendResponse(res, 200, "Service configuration saved successfully");
    } catch (error) { return next(error); }
};
