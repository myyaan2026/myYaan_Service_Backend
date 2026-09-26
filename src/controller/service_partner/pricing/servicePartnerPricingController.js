import { getPricingCatalog, getServicePricing, saveServicePricing } from "../../../models/service_partner/pricing/servicePartnerPricingModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const category = (value) => ["BIKE", "CAR"].includes(String(value ?? "").trim().toUpperCase()) ? String(value).trim().toUpperCase() : null;
const tyreType = (value) => {
    if (value === undefined || value === null || value === "") return null;
    const type = String(value).trim().toUpperCase().replace(/[ -]+/g, "_");
    return ["TUBELESS", "WITH_TUBE"].includes(type) ? type : undefined;
};
const money = (value) => value === undefined || value === null || value === "" ? null : Number(value);
const modelList = (value) => Array.isArray(value) ? value.map((model) => ({
    modelId: positiveId(model?.modelId),
    overridePrice: money(model?.overridePrice),
})) : [];

export const getMyPricingCatalog = async (req, res, next) => {
    const serviceCenterId = positiveId(req.query.serviceCenterId);
    const serviceId = positiveId(req.query.serviceId);
    const vehicleCategory = category(req.query.vehicleCategory);
    if (!serviceCenterId || !serviceId || !vehicleCategory) return sendResponse(res, 400, "serviceCenterId, serviceId and vehicleCategory (BIKE or CAR) are required");
    try {
        const data = await getPricingCatalog({ userId: req.auth.userId, serviceCenterId, serviceId, vehicleCategory });
        return data ? sendResponse(res, 200, "Pricing catalog fetched successfully", data) : sendResponse(res, 404, "Service centre or offered service not found");
    } catch (error) { return next(error); }
};

export const getMyServicePricing = async (req, res, next) => {
    const serviceCenterId = positiveId(req.query.serviceCenterId);
    const serviceId = positiveId(req.query.serviceId);
    const vehicleCategory = category(req.query.vehicleCategory);
    if (!serviceCenterId || !serviceId || !vehicleCategory) return sendResponse(res, 400, "serviceCenterId, serviceId and vehicleCategory (BIKE or CAR) are required");
    try { return sendResponse(res, 200, "Service pricing fetched successfully", await getServicePricing({ userId: req.auth.userId, serviceCenterId, serviceId, vehicleCategory })); }
    catch (error) { return next(error); }
};

export const updateMyServicePricing = async (req, res, next) => {
    const serviceCenterId = positiveId(req.body.serviceCenterId);
    const serviceId = positiveId(req.body.serviceId);
    const serviceOptionId = req.body.serviceOptionId === undefined || req.body.serviceOptionId === null ? null : positiveId(req.body.serviceOptionId);
    const vehicleCategory = category(req.body.vehicleCategory);
    const type = tyreType(req.body.tyreType);
    const defaultPrice = money(req.body.defaultPrice);
    const pickNDropCharge = money(req.body.pickNDropCharge);
    const homeServiceCharge = money(req.body.homeServiceCharge);
    const models = modelList(req.body.models);
    if (!serviceCenterId || !serviceId || !vehicleCategory || (req.body.serviceOptionId !== undefined && !serviceOptionId)
        || type === undefined || !Number.isFinite(defaultPrice) || defaultPrice < 0
        || (pickNDropCharge !== null && (!Number.isFinite(pickNDropCharge) || pickNDropCharge < 0))
        || (homeServiceCharge !== null && (!Number.isFinite(homeServiceCharge) || homeServiceCharge < 0))
        || models.some((model) => !model.modelId || (model.overridePrice !== null && (!Number.isFinite(model.overridePrice) || model.overridePrice < 0)))
        || new Set(models.map((model) => model.modelId)).size !== models.length) {
        return sendResponse(res, 400, "Provide valid pricing, vehicle category and unique model IDs");
    }
    try {
        const result = await saveServicePricing({ userId: req.auth.userId, serviceCenterId, serviceId, serviceOptionId, vehicleCategory, tyreType: type, defaultPrice, pickNDropCharge, homeServiceCharge, models });
        if (result === "center_or_service_not_found") return sendResponse(res, 404, "Service centre or offered service not found");
        if (result === "invalid_service_option") return sendResponse(res, 400, "serviceOptionId is required only for Bike Service and Car Service, and must belong to the service");
        if (result === "invalid_vehicle_category") return sendResponse(res, 400, "vehicleCategory is not supported by this service");
        if (result === "invalid_tyre_type") return sendResponse(res, 400, "tyreType (TUBELESS or WITH_TUBE) is required only for Puncture");
        if (result === "invalid_models") return sendResponse(res, 400, "One or more models are invalid, disabled or do not match vehicleCategory");
        return sendResponse(res, 200, "Service pricing saved successfully");
    } catch (error) { return next(error); }
};
