import {
    getServiceCenterTimingSlots,
    saveServiceCenterTimingSlots,
} from "../../../models/service_partner/timing_slots/servicePartnerTimingSlotsModel.js";
import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export const getMyTimingSlots = async (req, res, next) => {
    let serviceCenterId = positiveId(req.query.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
    }

    try {
        const data = await getServiceCenterTimingSlots({
            userId: req.auth.userId,
            serviceCenterId,
        });

        if (!data) {
            return sendResponse(res, 404, "Service centre not found");
        }

        return sendResponse(res, 200, "Service centre timing and slots fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

export const updateMyTimingSlots = async (req, res, next) => {
    let serviceCenterId = positiveId(req.body.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }

    if (!serviceCenterId) {
        return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
    }

    const {
        isOpen24x7 = false,
        openingTime = null,
        closingTime = null,
        openDays = null,
        defaultWalkInCapacity = 5,
        defaultPickNDropCapacity = 2,
        defaultHomeServiceCapacity = 2,
        slots = [],
        customSlots = [],
    } = req.body;

    const slotsInput = Array.isArray(slots) && slots.length ? slots : (Array.isArray(customSlots) ? customSlots : []);

    try {
        const result = await saveServiceCenterTimingSlots({
            userId: req.auth.userId,
            serviceCenterId,
            isOpen24x7,
            openingTime,
            closingTime,
            openDays,
            defaultWalkInCapacity,
            defaultPickNDropCapacity,
            defaultHomeServiceCapacity,
            slots: slotsInput,
        });

        if (result === "center_not_found") {
            return sendResponse(res, 404, "Active service centre not found");
        }
        if (result === "missing_timings") {
            return sendResponse(res, 400, "openingTime and closingTime are required when isOpen24x7 is false");
        }
        if (result === "invalid_time_format") {
            return sendResponse(res, 400, "Timings must be valid HH:MM format (e.g., '09:00', '21:00')");
        }
        if (result === "closing_must_be_after_opening") {
            return sendResponse(res, 400, "closingTime must be later than openingTime");
        }
        if (result === "min_two_hours_required") {
            return sendResponse(res, 400, "Opening to closing window must be at least 2 hours");
        }
        if (result === "slots_must_be_two_hours_multiples") {
            return sendResponse(res, 400, "Total operational hours between opening and closing must be an exact multiple of 2 hours");
        }
        if (result === "slots_must_have_two_hours_difference") {
            return sendResponse(res, 400, "Every slot must have exactly 2 hours difference between startTime and endTime (e.g. '09:00' to '11:00')");
        }
        if (result === "slot_outside_operating_hours") {
            return sendResponse(res, 400, "Custom slot times must fall within the service centre's opening and closing hours");
        }

        const updatedData = await getServiceCenterTimingSlots({
            userId: req.auth.userId,
            serviceCenterId,
        });

        return sendResponse(res, 200, "Service centre timing and slot capacities saved successfully", updatedData);
    } catch (error) {
        return next(error);
    }
};
