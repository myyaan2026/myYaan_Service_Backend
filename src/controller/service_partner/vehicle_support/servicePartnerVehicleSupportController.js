import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { getPartnerVehicleSupport, getVehicleCompanyCatalog, savePartnerVehicleSupport } from "../../../models/service_partner/vehicle_support/servicePartnerVehicleSupportModel.js";
import { sendResponse } from "../../../utils/response.js";

const id = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const category = (value) => ["BIKE", "CAR"].includes(String(value ?? "").trim().toUpperCase()) ? String(value).trim().toUpperCase() : null;
const normalizeTyre = (type) => {
    const upper = String(type ?? "").trim().toUpperCase().replace(/[ -]+/g, "_");
    if (upper.includes("TUBELESS")) return "TUBELESS";
    if (upper.includes("TUBE")) return "WITH_TUBE";
    return null;
};
const supportedTyres = (value) => [...new Set(Array.isArray(value) ? value.map(normalizeTyre).filter(Boolean) : [])];
const ids = (value) => [...new Set(Array.isArray(value) ? value.map(id).filter(Boolean) : [])];

const extractCompanyIds = (item) => {
    const list = [];
    if (Array.isArray(item?.companyIds)) list.push(...item.companyIds);
    if (Array.isArray(item?.companies)) {
        item.companies.forEach((comp) => {
            if (typeof comp === "number") list.push(comp);
            else if (comp && typeof comp.companyId === "number") list.push(comp.companyId);
            else if (comp && typeof comp.id === "number") list.push(comp.id);
        });
    }
    return ids(list);
};

export const listVehicleCompanies = async (req, res, next) => {
    const vehicleCategory = category(req.query.vehicleCategory);
    if (!vehicleCategory) return sendResponse(res, 400, "vehicleCategory must be BIKE or CAR");

    let serviceCenterId = id(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    const serviceId = id(req.query.serviceId);

    try {
        const companies = await getVehicleCompanyCatalog({
            vehicleCategory,
            userId: req.auth.userId,
            serviceCenterId,
            serviceId,
        });
        return sendResponse(res, 200, "Vehicle companies fetched successfully", companies);
    } catch (error) {
        return next(error);
    }
};

export const getMyVehicleSupport = async (req, res, next) => {
    let serviceCenterId = id(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    const serviceId = id(req.query.serviceId);
    if (!serviceCenterId || !serviceId) return sendResponse(res, 400, "serviceCenterId and serviceId are required");
    try {
        return sendResponse(res, 200, "Service vehicle support fetched successfully", await getPartnerVehicleSupport({ userId: req.auth.userId, serviceCenterId, serviceId }));
    } catch (error) { return next(error); }
};

export const updateMyVehicleSupport = async (req, res, next) => {
    let serviceCenterId = id(req.body.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    const serviceId = id(req.body.serviceId);

    let vehicleSupports = [];
    if (Array.isArray(req.body.vehicleSupports) && req.body.vehicleSupports.length) {
        vehicleSupports = req.body.vehicleSupports.map((item) => ({
            vehicleCategory: category(item?.vehicleCategory),
            companyIds: extractCompanyIds(item),
            tyreTypes: supportedTyres(item?.tyreTypes),
        }));
    } else if (req.body.companyIds || req.body.companies) {
        const cat = category(req.body.vehicleCategory);
        vehicleSupports = [{
            vehicleCategory: cat,
            companyIds: extractCompanyIds(req.body),
            tyreTypes: supportedTyres(req.body.tyreTypes),
        }];
    }

    if (!serviceCenterId || !serviceId || !vehicleSupports.length
        || vehicleSupports.some((item) => !item.vehicleCategory)
        || new Set(vehicleSupports.map((item) => item.vehicleCategory)).size !== vehicleSupports.length) {
        return sendResponse(res, 400, "Provide valid BIKE/CAR vehicleSupports");
    }

    try {
        const result = await savePartnerVehicleSupport({ userId: req.auth.userId, serviceCenterId, serviceId, vehicleSupports });
        if (result === "center_or_service_not_found") return sendResponse(res, 404, "Service centre or selected service not found");
        if (result === "invalid_vehicle_category") return sendResponse(res, 400, "The selected vehicle category is not supported by this service");
        if (result === "invalid_companies") return sendResponse(res, 400, "One or more company IDs are invalid or disabled");
        if (result === "invalid_support_details") return sendResponse(res, 400, "Puncture requires tyreTypes and does not accept companyIds; other services do not accept tyreTypes");
        return sendResponse(res, 200, "Service vehicle support saved successfully");
    } catch (error) { return next(error); }
};
