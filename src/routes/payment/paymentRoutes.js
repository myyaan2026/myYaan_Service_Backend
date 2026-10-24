import express from "express";
import { handleRazorpayWebhook } from "../../controller/payment/paymentWebhookController.js";

const router = express.Router();

// Public webhook route for Razorpay automated payment updates
router.post("/payments/razorpay-webhook", handleRazorpayWebhook);

export default router;

