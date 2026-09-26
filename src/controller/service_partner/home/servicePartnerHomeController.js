import { getPartnerAddedServices } from "../../../models/service_partner/home/servicePartnerHomeModel.js";
import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export const getPartnerHomeServices = async (req, res, next) => {
    let serviceCenterId = req.query.serviceCenterId === undefined ? null : positiveId(req.query.serviceCenterId);
    if (req.query.serviceCenterId !== undefined && !serviceCenterId) {
        return sendResponse(res, 400, "serviceCenterId must be a positive integer");
    }

    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Service centre details must be completed first");
    }

    const serviceId = req.query.serviceId === undefined ? null : positiveId(req.query.serviceId);
    if (req.query.serviceId !== undefined && !serviceId) {
        return sendResponse(res, 400, "serviceId must be a positive integer");
    }

    try {
        const services = await getPartnerAddedServices({
            userId: req.auth.userId,
            serviceCenterId,
            serviceId,
        });

        if (serviceId) {
            if (!services.length) {
                return sendResponse(res, 404, "Selected service is not added by this service centre");
            }
            return sendResponse(res, 200, "Home service details fetched successfully", services[0]);
        }

        return sendResponse(res, 200, "Home service list fetched successfully", services);
    } catch (error) {
        return next(error);
    }
};

