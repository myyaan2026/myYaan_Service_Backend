import { getMyServiceCenter, getServiceDetailsForPartner, getServicesForPartner } from "../servicePartnerModel.js";
import { getPartnerVehicleSupport } from "../vehicle_support/servicePartnerVehicleSupportModel.js";
import { getServicePricing } from "../pricing/servicePartnerPricingModel.js";

export const getPartnerAddedServices = async ({ userId, serviceCenterId = null, serviceId = null }) => {
    let resolvedCenterId = serviceCenterId;
    if (!resolvedCenterId) {
        const center = await getMyServiceCenter(userId);
        if (!center) return [];
        resolvedCenterId = center.serviceCenterId;
    }

    const allServices = await getServicesForPartner(userId, resolvedCenterId);
    let addedServices = (allServices || []).filter((s) => s.isSelected);

    if (serviceId) {
        addedServices = addedServices.filter((s) => s.serviceId === Number(serviceId));
    }

    const enriched = await Promise.all(
        addedServices.map(async (service) => {
            const [details, vehicleSupports, pricing] = await Promise.all([
                getServiceDetailsForPartner({
                    userId,
                    serviceCenterId: resolvedCenterId,
                    serviceId: service.serviceId,
                }),
                getPartnerVehicleSupport({
                    userId,
                    serviceCenterId: resolvedCenterId,
                    serviceId: service.serviceId,
                }),
                getServicePricing({
                    userId,
                    serviceCenterId: resolvedCenterId,
                    serviceId: service.serviceId,
                }),
            ]);

            const allCompanies = (vehicleSupports || []).flatMap((support) =>
                (support.companies || []).map((company) => ({
                    ...company,
                    vehicleCategory: support.vehicleCategory,
                }))
            );

            const selectedSubServicesList = (service.subServices || []).filter((sub) => sub.isSelected);

            return {
                serviceCenterId: service.serviceCenterId,
                serviceId: service.serviceId,
                serviceCode: service.serviceCode,
                serviceName: service.serviceName,
                serviceType: service.serviceType,
                serviceDescription: service.serviceDescription,
                vehicleCategory: service.vehicleCategory,
                isEnabled: service.isEnabled,
                isGloballyEnabled: service.isGloballyEnabled,
                status: details?.status || (service.isEnabled && service.isGloballyEnabled ? "Active" : "Inactive"),
                submittedAt: service.submittedAt,
                submittedOn: details?.submittedOn || null,
                serviceTypeSummary: details?.serviceTypeSummary || selectedSubServicesList.map((s) => s.subServiceName).join(", "),
                vehicleTypeSummary: details?.vehicleTypeSummary || (details?.selectedVehicleTypes || []).join(", "),
                tyreTypeSummary: details?.tyreTypeSummary || (details?.selectedTyreTypes || []).join(", "),
                selectedSubServices: details?.selectedSubServices || selectedSubServicesList.map((s) => s.subServiceName),
                subServices: selectedSubServicesList,
                selectedVehicleTypes: details?.selectedVehicleTypes || [],
                vehicleTypes: service.vehicleTypes || [],
                selectedTyreTypes: details?.selectedTyreTypes || [],
                tyreTypes: service.tyreTypes || [],
                vehicleSupports: vehicleSupports || [],
                companies: allCompanies,
                serviceOptions: (service.serviceOptions || []).filter((opt) => opt.isEnabled),
                pricing: pricing || [],
            };
        })
    );

    return enriched;
};

