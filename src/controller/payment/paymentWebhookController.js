import pool from "../../config/db.js";
import { recordBookingPayment } from "../../models/service_partner/booking/servicePartnerBookingModel.js";
import { verifyRazorpayWebhookSignature } from "../../utils/razorpay.js";

/**
 * POST /api/payments/razorpay-webhook
 * Handles incoming Razorpay webhook events (e.g. qr_code.credited, payment.captured).
 */
export const handleRazorpayWebhook = async (req, res, next) => {
    try {
        const signature = req.headers["x-razorpay-signature"];
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

        // If webhook secret is configured, verify HMAC signature
        if (webhookSecret && signature) {
            const isValid = verifyRazorpayWebhookSignature(JSON.stringify(req.body), signature, webhookSecret);
            if (!isValid) {
                console.warn("[Razorpay Webhook] Invalid webhook signature detected.");
                return res.status(400).json({ status: "error", message: "Invalid signature" });
            }
        }

        const event = req.body.event;
        console.log(`[Razorpay Webhook] Received event: ${event}`);

        let bookingId = null;
        let amount = null;
        let paymentId = null;

        if (event === "qr_code.credited") {
            const qrEntity = req.body.payload?.qr_code?.entity;
            const paymentEntity = req.body.payload?.payment?.entity;
            bookingId = qrEntity?.notes?.bookingId || paymentEntity?.notes?.bookingId;
            amount = paymentEntity?.amount ? paymentEntity.amount / 100 : null;
            paymentId = paymentEntity?.id;
        } else if (event === "payment.captured") {
            const paymentEntity = req.body.payload?.payment?.entity;
            bookingId = paymentEntity?.notes?.bookingId;
            amount = paymentEntity?.amount ? paymentEntity.amount / 100 : null;
            paymentId = paymentEntity?.id;
        }

        if (bookingId && amount && Number(amount) > 0) {
            // Find service center id for this booking
            const bCheck = await pool.query(
                `SELECT service_center_id FROM service_bookings WHERE booking_id = $1`,
                [bookingId]
            );

            if (bCheck.rowCount) {
                const serviceCenterId = bCheck.rows[0].service_center_id;
                await recordBookingPayment({
                    serviceCenterId,
                    bookingId: Number(bookingId),
                    amount: Number(amount),
                    paymentMode: "ONLINE",
                    transactionReference: paymentId || `RZP_${Date.now()}`,
                });
                console.log(`[Razorpay Webhook] Successfully recorded online payment of ₹${amount} for booking #${bookingId}`);
            }
        }

        return res.status(200).json({ status: "ok" });
    } catch (error) {
        console.error("[Razorpay Webhook] Error processing webhook:", error);
        return res.status(500).json({ status: "error", message: error.message });
    }
};

