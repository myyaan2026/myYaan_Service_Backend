import {
    getPartnerHomeBookingsOverview,
    getPartnerPreviousBookings,
    getPartnerUpcomingBookings,
    getPartnerBookingDetails,
    startBookingService,
    finishBookingService,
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
 * POST /api/service-partners/bookings/:bookingId/finish
 * Partner finishes the service, optionally adds extra amount, and triggers FCM notification.
 */
export const finishService = async (req, res, next) => {
    const bookingId = positiveId(req.params.bookingId);
    if (!bookingId) {
        return sendResponse(res, 400, "bookingId must be a positive integer");
    }

    const {
        extraAmount = 0,
        extraAmountReason = null,
        paymentMode = null,
        isCashCollected = false,
        completedChecklist = null,
        selectedChecklist = null,
        checklist = null,
    } = req.body;

    if (extraAmount < 0) {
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
            extraAmount: Number(extraAmount) || 0,
            extraAmountReason,
            paymentMode,
            isCashCollected: Boolean(isCashCollected),
            completedChecklist: resolvedChecklist,
        });

        return sendResponse(res, 200, "Service completed successfully", result);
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
        paymentMode = "CASH",
        paymentMethod = null,
        transactionReference = null,
    } = req.body;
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

