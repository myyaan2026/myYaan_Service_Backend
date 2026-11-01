import express from "express";
import { handleRazorpayWebhook, payBookingDueAmount } from "../../controller/payment/paymentWebhookController.js";

const router = express.Router();

// Public webhook route for Razorpay automated payment updates
router.post("/payments/razorpay-webhook", handleRazorpayWebhook);

// Customer payment route for paying booking due amounts (in-app or web)
router.post("/payments/bookings/:bookingId/pay", payBookingDueAmount);

export default router;

