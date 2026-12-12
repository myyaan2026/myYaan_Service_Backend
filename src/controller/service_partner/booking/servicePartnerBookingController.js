import {
    getPartnerHomeBookingsOverview,
    getPartnerPreviousBookings,
    getPartnerUpcomingBookings,
    getPartnerBookingDetails,
    markPartnerReachedLocation,
    submitVehiclePickup,
    startBookingService,
    addBookingExtraAmount,
    finishBookingService,
    submitVehicleDrop,
    recordBookingPayment,
    getBookingQrPaymentStatus,
} from "../../../models/service_partner/booking/servicePartnerBookingModel.js";
import { getMyServiceCenter } from "../../../models/service_partner/servicePartnerModel.js";
import { sendResponse } from "../../../utils/response.js";

const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

const resolveServiceCenterId = async (req) => {
    let serviceCenterId = positiveId(req.query?.serviceCenterId || req.body?.serviceCenterId);
    if (!serviceCenterId) {
        const center = await getMyServiceCenter(req.auth.userId);
        if (center) serviceCenterId = center.serviceCenterId;
    }
    return serviceCenterId;
};

/**
 * GET /api/service-partners/home/bookings
 * Returns last service details & latest upcoming service details for Home screen.
 */
export const getHomeBookings = async (req, res, next) => {
    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const data = await getPartnerHomeBookingsOverview({ serviceCenterId });
        return sendResponse(res, 200, "Home booking overview fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/service-partners/bookings/previous
 * View all previous (completed or cancelled) bookings.
 */
export const getPreviousBookings = async (req, res, next) => {
    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const { page = 1, limit = 20 } = req.query;
        const data = await getPartnerPreviousBookings({
            serviceCenterId,
            page,
            limit,
        });

        return sendResponse(res, 200, "Previous bookings fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/service-partners/bookings/upcoming
 * View all upcoming bookings.
 */
export const getUpcomingBookings = async (req, res, next) => {
    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const { page = 1, limit = 20 } = req.query;
        const data = await getPartnerUpcomingBookings({
            serviceCenterId,
            page,
            limit,
        });

        return sendResponse(res, 200, "Upcoming bookings fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/service-partners/bookings/:bookingId
 * View single booking details.
 */
export const getBookingDetails = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const data = await getPartnerBookingDetails({ serviceCenterId, bookingId });
        if (!data) {
            return sendResponse(res, 404, "Booking not found for this service centre");
        }

        return sendResponse(res, 200, "Booking details fetched successfully", data);
    } catch (error) {
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/reach-location
 * Partner marks arrival at customer location (HOME_SERVICE or PICK_N_DROP pickup).
 */
export const reachLocation = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const photos = req.body?.photos || req.body || null;
        const data = await markPartnerReachedLocation({ serviceCenterId, bookingId, photos });
        return sendResponse(res, 200, "Reached customer location successfully", data);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/pickup
 * Partner uploads 4 vehicle photos (front, back, left, right) and marks vehicle picked up (PICK_N_DROP).
 */
export const pickupVehicle = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const photos = req.body?.photos || req.body || {};
        const data = await submitVehiclePickup({ serviceCenterId, bookingId, photos });
        return sendResponse(res, 200, "Vehicle picked up successfully", data);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/start
 * Partner starts the service when vehicle arrives.
 */
export const startService = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const data = await startBookingService({ serviceCenterId, bookingId });
        return sendResponse(res, 200, "Service started successfully", data);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/extra-amount
 * Partner adds or updates extra amount before completing the service.
 */
export const addExtraAmount = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    const { extraAmount, extraAmountReason = null } = req.body || {};
    if (extraAmount === undefined || extraAmount === null || Number.isNaN(Number(extraAmount)) || Number(extraAmount) < 0) {
        return sendResponse(res, 400, "extraAmount must be a non-negative number");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const data = await addBookingExtraAmount({
            serviceCenterId,
            bookingId,
            extraAmount: Number(extraAmount),
            extraAmountReason,
        });
        return sendResponse(res, 200, "Extra amount updated successfully", data);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/finish
 * Partner finishes the service, optionally adds extra amount, and triggers FCM notification.
 */
export const finishService = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    const {
        extraAmount = undefined,
        extraAmountReason = undefined,
        paymentMode = null,
        isCashCollected = false,
        completedChecklist = null,
        selectedChecklist = null,
        checklist = null,
        photos = null,
    } = req.body;

    if (extraAmount !== undefined && extraAmount !== null && Number(extraAmount) < 0) {
        return sendResponse(res, 400, "extraAmount cannot be negative");
    }

    const resolvedChecklist = completedChecklist ?? selectedChecklist ?? checklist ?? [];
    if (!Array.isArray(resolvedChecklist)) {
        return sendResponse(res, 400, "completedChecklist must be an array of checklist items");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const result = await finishBookingService({
            serviceCenterId,
            bookingId,
            extraAmount: extraAmount !== undefined && extraAmount !== null ? Number(extraAmount) : undefined,
            extraAmountReason,
            paymentMode,
            isCashCollected: Boolean(isCashCollected),
            completedChecklist: resolvedChecklist,
            photos: photos || req.body || null,
        });

        const msg = result.booking?.bookingStatus === "COMPLETED"
            ? "Service completed successfully"
            : "Service work completed. Waiting for customer payment";
        return sendResponse(res, 200, msg, result);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/drop
 * Partner submits 4 drop photos (front, back, left, right) and selects payment mode (CASH or ONLINE) for PICK_N_DROP.
 */
export const dropVehicle = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    const {
        photos = null,
        paymentMode = null,
        isCashCollected = false,
    } = req.body || {};

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const result = await submitVehicleDrop({
            serviceCenterId,
            bookingId,
            photos: photos || req.body || {},
            paymentMode,
            isCashCollected: Boolean(isCashCollected),
        });

        const message = result.booking?.bookingStatus === "COMPLETED"
            ? "Vehicle dropped and service completed successfully"
            : "Vehicle dropped. Payment request sent to customer";
        return sendResponse(res, 200, message, result);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * POST /api/service-partners/bookings/:bookingId/payment
 * Record payment made via CASH or ONLINE.
 */
export const recordPayment = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    const {
        amount,
        paymentMode = "ONLINE",
        paymentMethod = null,
        transactionReference = null,
    } = req.body;
    if (String(paymentMode).toUpperCase() === "CASH") {
        return sendResponse(res, 400, "Record cash payment is not allowed separately; select CASH when completing or dropping the service");
    }
    if (!amount || Number(amount) <= 0) {
        return sendResponse(res, 400, "amount must be greater than zero");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const data = await recordBookingPayment({
            serviceCenterId,
            bookingId,
            amount: Number(amount),
            paymentMode,
            paymentMethod,
            transactionReference,
        });

        return sendResponse(res, 200, "Payment recorded successfully", data);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

/**
 * GET /api/service-partners/bookings/:bookingId/qr-payment-status
 * Partner app checks if the QR payment has been completed by customer.
 */
export const checkBookingQrPaymentStatus = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    try {
        const serviceCenterId = await resolveServiceCenterId(req);
        if (!serviceCenterId) {
            return sendResponse(res, 404, "Active service centre not found. Please complete address first.");
        }

        const data = await getBookingQrPaymentStatus({ serviceCenterId, bookingId });
        return sendResponse(res, 200, "Payment status checked successfully", data);
    } catch (error) {
        if (error.statusCode) {
            return sendResponse(res, error.statusCode, error.message);
        }
        return next(error);
    }
};

