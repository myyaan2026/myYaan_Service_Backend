import { getPricingCatalog, getServicePricing, saveServicePricing } from "../../../models/service_partner/pricing/servicePartnerPricingModel.js";
import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const category = (value) => {
    if (!value) return null;
    const upper = String(value).trim().toUpperCase();
    return ["BIKE", "CAR"].includes(upper) ? upper : null;
};
const tyreType = (value) => {
    if (!value) return null;
    const upper = String(value).trim().toUpperCase().replace(/[ -]+/g, "_");
    if (upper.includes("TUBELESS")) return "TUBELESS";
    if (upper.includes("TUBE")) return "WITH_TUBE";
    return null;
};
const money = (value) => value === undefined || value === null || value === "" ? null : Number(value);
const ids = (value) => [...new Set(Array.isArray(value) ? value.map(positiveId).filter(Boolean) : [])];

const parsePriceItem = (raw, defaultCategory = null) => {
    const serviceOptionId = positiveId(raw?.serviceOptionId);
    const vehicleCategory = category(raw?.vehicleCategory) || category(defaultCategory);
    const type = tyreType(raw?.tyreType);
    const defaultPrice = money(raw?.defaultPrice);
    const pickNDropCharge = money(raw?.pickNDropCharge);
    const homeServiceCharge = money(raw?.homeServiceCharge);
    const brandIds = ids(raw?.brandIds || raw?.companyIds);
    const models = Array.isArray(raw?.models) ? raw.models.map((m) => ({
        modelId: positiveId(m?.modelId || m?.id),
        overridePrice: money(m?.overridePrice),
    })).filter((m) => Boolean(m.modelId)) : [];

    return {
        serviceOptionId,
        vehicleCategory,
        tyreType: type,
        defaultPrice,
        pickNDropCharge,
        homeServiceCharge,
        brandIds,
        models,
    };
};

export const getMyPricingCatalog = async (req, res, next) => {
    let serviceCenterId = positiveId(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    const serviceId = positiveId(req.query.serviceId);
    const vehicleCategory = category(req.query.vehicleCategory);

    if (!serviceCenterId || !serviceId) {
        return sendResponse(res, 400, "serviceId is required and active service centre must exist");
    }

    try {
        const data = await getPricingCatalog({
            userId: req.auth.userId,
            serviceCenterId,
            serviceId,
            vehicleCategory,
        });
        return data
            ? sendResponse(res, 200, "Pricing catalog fetched successfully", data)
            : sendResponse(res, 404, "Service centre or offered service not found");
    } catch (error) {
        return next(error);
    }
};

export const getMyServicePricing = async (req, res, next) => {
    let serviceCenterId = positiveId(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    const serviceId = positiveId(req.query.serviceId);
    const vehicleCategory = category(req.query.vehicleCategory);
    const serviceOptionId = positiveId(req.query.serviceOptionId);

    if (!serviceCenterId || !serviceId) {
        return sendResponse(res, 400, "serviceId is required and active service centre must exist");
    }

    try {
        const pricing = await getServicePricing({
            userId: req.auth.userId,
            serviceCenterId,
            serviceId,
            vehicleCategory,
            serviceOptionId,
        });
        return sendResponse(res, 200, "Service pricing fetched successfully", pricing);
    } catch (error) {
        return next(error);
    }
};

export const updateMyServicePricing = async (req, res, next) => {
    let serviceCenterId = positiveId(req.body.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    const serviceId = positiveId(req.body.serviceId);
    if (!serviceCenterId || !serviceId) {
        return sendResponse(res, 400, "serviceId is required and active service centre must exist");
    }

    let pricingItems = [];
    if (Array.isArray(req.body.pricing) && req.body.pricing.length) {
        pricingItems = req.body.pricing.map((p) => parsePriceItem(p, req.body.vehicleCategory));
    } else {
        pricingItems = [parsePriceItem(req.body, req.body.vehicleCategory)];
    }

    for (const item of pricingItems) {
        if (!item.vehicleCategory) {
            return sendResponse(res, 400, "vehicleCategory (BIKE or CAR) is required for each pricing configuration");
        }
        if (!Number.isFinite(item.defaultPrice) || item.defaultPrice < 0) {
            return sendResponse(res, 400, "defaultPrice must be a valid non-negative number");
        }
        if (item.pickNDropCharge !== null && (!Number.isFinite(item.pickNDropCharge) || item.pickNDropCharge < 0)) {
            return sendResponse(res, 400, "pickNDropCharge must be a valid non-negative number if provided");
        }
        if (item.homeServiceCharge !== null && (!Number.isFinite(item.homeServiceCharge) || item.homeServiceCharge < 0)) {
            return sendResponse(res, 400, "homeServiceCharge must be a valid non-negative number if provided");
        }
        if (item.models.some((m) => m.overridePrice !== null && (!Number.isFinite(m.overridePrice) || m.overridePrice < 0))) {
            return sendResponse(res, 400, "overridePrice for models must be a valid non-negative number");
        }
    }

    try {
        const result = await saveServicePricing({
            userId: req.auth.userId,
            serviceCenterId,
            serviceId,
            pricingItems,
        });

        if (result === "center_or_service_not_found") return sendResponse(res, 404, "Service centre or offered service not found");
        if (result === "invalid_service_option") return sendResponse(res, 400, "serviceOptionId is required for Bike Service and Car Service, and must belong to the service");
        if (result === "invalid_vehicle_category") return sendResponse(res, 400, "vehicleCategory is not supported by this service");
        if (result === "invalid_tyre_type") return sendResponse(res, 400, "tyreType (TUBELESS or WITH_TUBE) is required only for Puncture");
        if (result === "invalid_models") return sendResponse(res, 400, "One or more vehicle model IDs are invalid, disabled, or do not match vehicle category");

        return sendResponse(res, 200, "Service pricing saved successfully");
    } catch (error) {
        return next(error);
    }
};
