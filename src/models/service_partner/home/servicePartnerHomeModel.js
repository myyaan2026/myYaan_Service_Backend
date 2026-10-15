import { getMyServiceCenter, getServicesForPartner } from "../servicePartnerModel.js";

const formatSubmittedDate = (date) => {
    if (!date) return null;
    const d = new Date(date);
    if (isNaN(d.getTime())) return null;
    const day = String(d.getDate()).padStart(2, "0");
    const month = d.toLocaleString("en-US", { month: "short" });
    const year = d.getFullYear();
    const hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    const hour12 = hours % 12 || 12;
    return `${day} ${month} ${year}, ${String(hour12).padStart(2, "0")}:${minutes} ${ampm}`;
};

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

    return addedServices.map((service) => {
        const selectedSubServices = (service.subServices || []).filter((sub) => sub.isSelected);
        const serviceTypeSummary = selectedSubServices.map((s) => {
            if (s.distanceKm) {
                return `${s.subServiceName} (${Number(s.distanceKm)} km)`;
            }
            return s.subServiceName;
        }).join(", ");
        const vehicleTypeSummary = (service.selectedVehicleTypes || [])
            .map((v) => (v === "BIKE" ? "Bike" : v === "CAR" ? "Car" : v))
            .join(", ");
        const tyreTypeSummary = (service.selectedTyreTypes || [])
            .map((t) => (t === "TUBELESS" ? "Tubeless Tyre" : t === "TUBE" || t === "WITH_TUBE" ? "Tube Tyre" : t))
            .join(", ");

        return {
            serviceCenterId: resolvedCenterId,
            serviceId: service.serviceId,
            serviceCode: service.serviceCode,
            serviceName: service.serviceName,
            serviceType: service.serviceType,
            status: service.isEnabled && service.isGloballyEnabled ? "Active" : "Inactive",
            submittedAt: service.submittedAt,
            submittedOn: formatSubmittedDate(service.submittedAt),
            serviceTypeSummary,
            vehicleTypeSummary,
            tyreTypeSummary,
            homeServiceDistanceKm: service.homeServiceDistanceKm !== null && service.homeServiceDistanceKm !== undefined
                ? Number(service.homeServiceDistanceKm) : null,
            pickNDropDistanceKm: service.pickNDropDistanceKm !== null && service.pickNDropDistanceKm !== undefined
                ? Number(service.pickNDropDistanceKm) : null,
            subServices: selectedSubServices.map((sub) => ({
                subServiceId: sub.subServiceId,
                subServiceCode: sub.subServiceCode,
                subServiceName: sub.subServiceName,
                requiresDistance: sub.requiresDistance,
                distanceKm: sub.distanceKm !== null && sub.distanceKm !== undefined ? Number(sub.distanceKm) : null,
            })),
            vehicleTypes: service.selectedVehicleTypes || [],
            tyreTypes: service.selectedTyreTypes || [],
        };
    });
};

