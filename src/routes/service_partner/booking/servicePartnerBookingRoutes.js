import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import {
    getHomeBookings,
    getPreviousBookings,
    getUpcomingBookings,
    getBookingDetails,
    reachLocation,
    pickupVehicle,
    startService,
    addExtraAmount,
    finishService,
    dropVehicle,
    recordPayment,
    checkBookingQrPaymentStatus,
} from "../../../controller/service_partner/booking/servicePartnerBookingController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

// Home overview (also supports /service-partners/bookings/overview)
router.get("/service-partners/home/bookings", ...partnerOnly, getHomeBookings);
router.get("/service-partners/bookings/overview", ...partnerOnly, getHomeBookings);

// Bookings lists
router.get("/service-partners/bookings/previous", ...partnerOnly, getPreviousBookings);
router.get("/service-partners/bookings/upcoming", ...partnerOnly, getUpcomingBookings);

// Booking details
router.get("/service-partners/bookings/:bookingId", ...partnerOnly, getBookingDetails);

// Service actions
router.post("/service-partners/bookings/:bookingId/reach-location", ...partnerOnly, reachLocation);
router.post("/service-partners/bookings/:bookingId/pickup", ...partnerOnly, pickupVehicle);
router.post("/service-partners/bookings/:bookingId/start", ...partnerOnly, startService);
router.post("/service-partners/bookings/:bookingId/extra-amount", ...partnerOnly, addExtraAmount);
router.post("/service-partners/bookings/:bookingId/finish", ...partnerOnly, finishService);
router.post("/service-partners/bookings/:bookingId/drop", ...partnerOnly, dropVehicle);
router.post("/service-partners/bookings/:bookingId/payment", ...partnerOnly, recordPayment);
router.get("/service-partners/bookings/:bookingId/qr-payment-status", ...partnerOnly, checkBookingQrPaymentStatus);

export default router;
