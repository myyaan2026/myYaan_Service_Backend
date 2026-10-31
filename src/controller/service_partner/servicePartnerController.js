import {
    createServiceCenter, getEnabledServices, getMyServiceCenter, getServicesForPartner,
    getSelectedServices, getServiceCenter, getServiceCenters, getServicePartnerOnboarding,
    deleteMyServiceConfiguration, getServiceDetailsForPartner, saveMyServiceCenter, saveMyServiceConfigurations, saveMyServiceOffers, saveServiceOffers, updateServiceCenter,
} from "../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../utils/response.js";

const cleanText = (value) => String(value ?? "").trim();
const optionalNumber = (value) => value === undefined || value === null || value === "" ? null : Number(value);
const positiveId = (value) => {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const parseCenter = (req, includeId) => ({
    userId: req.auth.userId,
    ...(includeId && { serviceCenterId: positiveId(req.body.serviceCenterId) }),
    serviceCenterName: cleanText(req.body.serviceCenterName),
    serviceCenterPicId: cleanText(
        req.body.serviceCenterPicId ||
        req.body.service_center_pic_id ||
        req.body.mediaId ||
        req.body.media_id
    ) || null,
    serviceCenterPicUrl: cleanText(req.body.serviceCenterPicUrl || req.body.service_center_pic_url) || null,
    addressLine1: cleanText(req.body.addressLine1),
    addressLine2: cleanText(req.body.addressLine2) || null,
    city: cleanText(req.body.city), state: cleanText(req.body.state),
    pincode: cleanText(req.body.pincode), latitude: optionalNumber(req.body.latitude),
    longitude: optionalNumber(req.body.longitude),
});

const validateCenter = (res, details, includeId) => {
    if (includeId && !details.serviceCenterId) return sendResponse(res,400,"Service center ID must be a positive integer");
    if (!details.serviceCenterName || !details.addressLine1 || !details.city || !details.state) {
        return sendResponse(res,400,"Required service centre details must be provided");
    }
    if (!/^\d{6}$/.test(details.pincode)) return sendResponse(res,400,"Pincode must contain 6 digits");
    if ((details.latitude===null)!==(details.longitude===null)) return sendResponse(res,400,"Latitude and longitude must be provided together");
    if (details.latitude!==null && (!Number.isFinite(details.latitude)||details.latitude < -90||details.latitude > 90)) return sendResponse(res,400,"Latitude must be between -90 and 90");
    if (details.longitude!==null && (!Number.isFinite(details.longitude)||details.longitude < -180||details.longitude > 180)) return sendResponse(res,400,"Longitude must be between -180 and 180");
    return null;
};

export const listServices = async (req,res,next) => {
    try { return sendResponse(res,200,"Service list fetched successfully",await getEnabledServices()); }
    catch(error){ return next(error); }
};

export const getServiceById = async (req,res,next) => {
    const serviceId=positiveId(req.query.serviceId);
    if(!serviceId) return sendResponse(res,400,"Service ID query parameter is required");
    try {
        const service=await getEnabledServices(serviceId);
        if(!service) return sendResponse(res,404,"Service not found");
        return sendResponse(res,200,"Service fetched successfully",service);
    } catch(error){ return next(error); }
};

export const getOnboarding = async (req,res,next) => {
    try {
        const data=await getServicePartnerOnboarding(req.auth.userId);
        if(!data) return sendResponse(res,404,"Verified service partner not found");
        return sendResponse(res,200,"Onboarding details fetched successfully",data);
    } catch(error){ return next(error); }
};

export const listCenters = async (req,res,next) => {
    try { return sendResponse(res,200,"Service centres fetched successfully",await getServiceCenters(req.auth.userId)); }
    catch(error){ return next(error); }
};

export const getCenter = async (req,res,next) => {
    const serviceCenterId=positiveId(req.query.serviceCenterId);
    if(!serviceCenterId) return sendResponse(res,400,"Service center ID query parameter is required");
    try {
        const center=await getServiceCenter(req.auth.userId,serviceCenterId);
        if(!center) return sendResponse(res,404,"Service centre not found");
        return sendResponse(res,200,"Service centre fetched successfully",center);
    } catch(error){ return next(error); }
};

export const createCenter = async (req,res,next) => {
    const details=parseCenter(req,false); const invalid=validateCenter(res,details,false); if(invalid) return invalid;
    try {
        const result=await createServiceCenter(details);
        if(result.status==="partner_not_found") return sendResponse(res,404,"Verified service partner not found");
        if(result.status==="media_not_found") return sendResponse(res,404,"Service center image / media not found. Please upload the image first.");
        const center=await getServiceCenter(req.auth.userId,result.serviceCenterId);
        return sendResponse(res,201,"Service centre created successfully",center || {serviceCenterId:result.serviceCenterId});
    } catch(error){ return next(error); }
};

export const updateCenter = async (req,res,next) => {
    const details=parseCenter(req,true); const invalid=validateCenter(res,details,true); if(invalid) return invalid;
    try {
        const result=await updateServiceCenter(details);
        if(result.status==="center_not_found") return sendResponse(res,404,"Service centre not found");
        if(result.status==="media_not_found") return sendResponse(res,404,"Service center image / media not found. Please upload the image first.");
        const center=await getServiceCenter(req.auth.userId,details.serviceCenterId);
        return sendResponse(res,200,"Details are filled successfully",center);
    } catch(error){ return next(error); }
};

export const getMyServiceCenterAddress = async (req,res,next) => {
    try {
        const center=await getMyServiceCenter(req.auth.userId);
        if(!center) return sendResponse(res,404,"Service centre address not found");
        return sendResponse(res,200,"Service centre address fetched successfully",center);
    } catch(error){ return next(error); }
};

export const updateMyServiceCenterAddress = async (req,res,next) => {
    const details=parseCenter(req,false); const invalid=validateCenter(res,details,false); if(invalid) return invalid;
    try {
        const result=await saveMyServiceCenter(details);
        if(result.status==="partner_not_found") return sendResponse(res,404,"Verified service partner not found");
        if(result.status==="media_not_found") return sendResponse(res,404,"Service center image / media not found. Please upload the image first.");
        const center=await getMyServiceCenter(req.auth.userId);
        return sendResponse(res,200,"Service centre address saved successfully",center);
    } catch(error){ return next(error); }
};

export const getCenterServices = async (req,res,next) => {
    const serviceCenterId=positiveId(req.query.serviceCenterId);
    if(!serviceCenterId) return sendResponse(res,400,"Service center ID query parameter is required");
    try { return sendResponse(res,200,"Selected services fetched successfully",await getSelectedServices(req.auth.userId,serviceCenterId)); }
    catch(error){ return next(error); }
};

export const updateServiceOffers = async (req,res,next) => {
    const serviceCenterId=positiveId(req.body.serviceCenterId);
    const serviceIds=[...new Set(Array.isArray(req.body.serviceIds)?req.body.serviceIds.map(Number):[])];
    if(!serviceCenterId) return sendResponse(res,400,"Service center ID must be a positive integer");
    if(!serviceIds.length||serviceIds.some(id=>!Number.isSafeInteger(id)||id<1)) return sendResponse(res,400,"Select at least one valid service");
    try {
        const result=await saveServiceOffers({userId:req.auth.userId,serviceCenterId,serviceIds});
        if(result.status==="center_not_found") return sendResponse(res,404,"Service centre not found");
        if(result.status==="invalid_services") return sendResponse(res,400,"One or more selected services are invalid or disabled");
        return sendResponse(res,200,"Details are filled successfully");
    } catch(error){ return next(error); }
};

const parseServiceIds = (body) => [...new Set(Array.isArray(body.serviceIds)?body.serviceIds.map(Number):[])];
const configuredVehicles = (value) => Array.isArray(value) ? value.map((entry) => ({
    vehicleCategory: ["BIKE", "CAR"].includes(String(entry?.vehicleCategory ?? "").toUpperCase())
        ? String(entry.vehicleCategory).toUpperCase() : null,
    modelIds: [...new Set(Array.isArray(entry?.modelIds) ? entry.modelIds.map(positiveId) : [])],
})) : [];

const normalizeVehicleTypes = (arr) => {
    if (!Array.isArray(arr)) return [];
    return [...new Set(arr.map((item) => {
        const val = String(item ?? "").toUpperCase().trim();
        if (val === "BIKE") return "BIKE";
        if (val === "CAR") return "CAR";
        return null;
    }).filter(Boolean))];
};

const normalizeTyreTypes = (arr) => {
    if (!Array.isArray(arr)) return [];
    return [...new Set(arr.map((item) => {
        const val = String(item ?? "").toUpperCase().trim();
        if (val.includes("TUBELESS")) return "TUBELESS";
        if (val.includes("TUBE")) return "TUBE";
        return null;
    }).filter(Boolean))];
};

export const getMyServices = async (req, res, next) => {
    const serviceCenterId = req.query.serviceCenterId === undefined ? null : positiveId(req.query.serviceCenterId);
    if (req.query.serviceCenterId !== undefined && !serviceCenterId) {
        return sendResponse(res, 400, "serviceCenterId must be a positive integer");
    }
    try {
        return sendResponse(
            res,
            200,
            "Service list fetched successfully",
            await getServicesForPartner(req.auth.userId, serviceCenterId),
        );
    } catch (error) { return next(error); }
};

export const getMyServiceDetails = async (req, res, next) => {
    let serviceCenterId = req.query.serviceCenterId === undefined ? null : positiveId(req.query.serviceCenterId);
    if (req.query.serviceCenterId !== undefined && !serviceCenterId) {
        return sendResponse(res, 400, "serviceCenterId must be a positive integer");
    }
    const serviceId = positiveId(req.query.serviceId);
    if (!serviceId) return sendResponse(res, 400, "serviceId is required and must be a positive integer");
    try {
        const service = await getServiceDetailsForPartner({ userId: req.auth.userId, serviceCenterId, serviceId });
        return service ? sendResponse(res, 200, "Service details fetched successfully", service) : sendResponse(res, 404, "Selected active service not found");
    } catch (error) { return next(error); }
};

export const deleteMyService = async (req, res, next) => {
    const serviceCenterId = req.body.serviceCenterId === undefined ? null : positiveId(req.body.serviceCenterId);
    if (req.body.serviceCenterId !== undefined && !serviceCenterId) {
        return sendResponse(res, 400, "serviceCenterId must be a positive integer");
    }
    const serviceId = positiveId(req.body.serviceId);
    if (!serviceId) return sendResponse(res, 400, "serviceId is required and must be a positive integer");
    try {
        const result = await deleteMyServiceConfiguration({ userId: req.auth.userId, serviceCenterId, serviceId });
        if (result === "center_not_found") return sendResponse(res, 404, "Service centre not found");
        if (result === "not_found") return sendResponse(res, 404, "Selected service not found");
        return sendResponse(res, 200, "Service deleted successfully");
    } catch (error) { return next(error); }
};

const parseDistanceValue = (val) => {
    if (val === undefined || val === null || val === "") return null;
    const num = Number(val);
    if (!Number.isFinite(num)) return null;
    return num;
};

const parseSubServicesInput = (serviceInput, rootBody = {}) => {
    if (Array.isArray(serviceInput?.subServices) && serviceInput.subServices.length) {
        return serviceInput.subServices.map((item) => {
            if (typeof item === "number" || (typeof item === "string" && !isNaN(Number(item)))) {
                return {
                    subServiceId: positiveId(item),
                    subServiceCode: null,
                    distanceKm: null,
                };
            }
            const code = item?.subServiceCode ? String(item.subServiceCode).toUpperCase().trim() : null;
            const distance = parseDistanceValue(
                item?.distanceKm ?? item?.distance ?? item?.radius ?? item?.serviceRadiusKm
            );
            return {
                subServiceId: positiveId(item?.subServiceId ?? item?.id),
                subServiceCode: code,
                distanceKm: distance,
            };
        }).filter((s) => s.subServiceId || s.subServiceCode);
    }

    const rawIds = Array.isArray(serviceInput?.subServiceIds) ? serviceInput.subServiceIds.map(positiveId).filter(Boolean) : [];
    const homeDistance = parseDistanceValue(
        serviceInput?.homeServiceDistanceKm ??
        serviceInput?.homeServiceDistance ??
        serviceInput?.homeDistance ??
        serviceInput?.homeServiceRadiusKm ??
        serviceInput?.distances?.HOME_SERVICE ??
        rootBody?.homeServiceDistanceKm ??
        rootBody?.homeServiceDistance ??
        rootBody?.homeDistance ??
        rootBody?.homeServiceRadiusKm ??
        rootBody?.distances?.HOME_SERVICE
    );
    const pickNDropDistance = parseDistanceValue(
        serviceInput?.pickNDropDistanceKm ??
        serviceInput?.pickNDropDistance ??
        serviceInput?.pickDropDistance ??
        serviceInput?.pickNDropRadiusKm ??
        serviceInput?.distances?.PICK_N_DROP ??
        rootBody?.pickNDropDistanceKm ??
        rootBody?.pickNDropDistance ??
        rootBody?.pickDropDistance ??
        rootBody?.pickNDropRadiusKm ??
        rootBody?.distances?.PICK_N_DROP
    );

    return rawIds.map((id) => ({
        subServiceId: id,
        subServiceCode: null,
        distanceKm: null,
        homeDistance,
        pickNDropDistance,
    }));
};

export const updateMyServices = async (req, res, next) => {
    let serviceCenterId = positiveId(req.body.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    if (!serviceCenterId) return sendResponse(res, 404, "Service centre details must be completed first");

    let services = [];
    if (Array.isArray(req.body.services)) {
        services = req.body.services.map((service) => {
            const parsedSubServices = parseSubServicesInput(service, req.body);
            return {
                serviceId: positiveId(service?.serviceId),
                subServices: parsedSubServices,
                subServiceIds: [...new Set(parsedSubServices.map((s) => s.subServiceId).filter(Boolean))],
                homeServiceDistanceKm: parseDistanceValue(service?.homeServiceDistanceKm ?? service?.homeServiceDistance ?? req.body?.homeServiceDistanceKm),
                pickNDropDistanceKm: parseDistanceValue(service?.pickNDropDistanceKm ?? service?.pickNDropDistance ?? req.body?.pickNDropDistanceKm),
                vehicleTypes: normalizeVehicleTypes(service?.vehicleTypes ?? service?.supportedVehicles),
                tyreTypes: normalizeTyreTypes(service?.tyreTypes ?? service?.tyreType),
                vehicleModels: configuredVehicles(service?.vehicleModels),
            };
        });
    } else if (req.body.serviceId !== undefined) {
        const parsedSubServices = parseSubServicesInput(req.body, req.body);
        services = [{
            serviceId: positiveId(req.body.serviceId),
            subServices: parsedSubServices,
            subServiceIds: [...new Set(parsedSubServices.map((s) => s.subServiceId).filter(Boolean))],
            homeServiceDistanceKm: parseDistanceValue(req.body.homeServiceDistanceKm ?? req.body.homeServiceDistance),
            pickNDropDistanceKm: parseDistanceValue(req.body.pickNDropDistanceKm ?? req.body.pickNDropDistance),
            vehicleTypes: normalizeVehicleTypes(req.body.vehicleTypes ?? req.body.supportedVehicles),
            tyreTypes: normalizeTyreTypes(req.body.tyreTypes ?? req.body.tyreType),
            vehicleModels: configuredVehicles(req.body.vehicleModels),
        }];
    }

    if (!services.length || services.some((service) => !service.serviceId || (!service.subServices.length && !service.subServiceIds.length))) {
        return sendResponse(res, 400, "Provide at least one service with its selected subServiceIds or subServices");
    }
    if (new Set(services.map((service) => service.serviceId)).size !== services.length) {
        return sendResponse(res, 400, "Each serviceId must be included only once");
    }

    try {
        const result = await saveMyServiceConfigurations({
            userId: req.auth.userId,
            serviceCenterId,
            services,
            replaceAll: req.body.replaceAll === true,
        });
        if (result.status === "center_not_found") return sendResponse(res, 404, "Service centre details must be completed first");
        if (result.status === "partner_not_found") return sendResponse(res, 404, "Verified service partner not found");
        if (result.status === "invalid_services") return sendResponse(res, 400, "One or more selected services are invalid or disabled");
        if (result.status === "invalid_sub_services") return sendResponse(res, 400, "One or more selected sub-services are invalid or disabled for its service");
        if (result.status === "invalid_distance") return sendResponse(res, 400, result.message || "Distance must be greater than 0 km");
        if (result.status === "invalid_vehicle_models") return sendResponse(res, 400, "One or more vehicle models are invalid or do not match the selected service");
        return sendResponse(res, 200, "Services saved successfully", { serviceCenterId: result.serviceCenterId });
    } catch (error) { return next(error); }
};
