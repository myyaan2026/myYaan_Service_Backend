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

        // If webhook secret is configured, verify HMAC signature against raw request body
        if (webhookSecret && signature) {
            const payloadToVerify = req.rawBody || JSON.stringify(req.body);
            const isValid = verifyRazorpayWebhookSignature(payloadToVerify, signature, webhookSecret);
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
        let paymentMethod = null;

        if (event === "qr_code.credited") {
            const qrEntity = req.body.payload?.qr_code?.entity;
            const paymentEntity = req.body.payload?.payment?.entity;
            bookingId = qrEntity?.notes?.bookingId || paymentEntity?.notes?.bookingId;
            amount = paymentEntity?.amount ? paymentEntity.amount / 100 : null;
            paymentId = paymentEntity?.id;
            paymentMethod = paymentEntity?.method || "UPI";
        } else if (event === "payment.captured") {
            const paymentEntity = req.body.payload?.payment?.entity;
            bookingId = paymentEntity?.notes?.bookingId;
            amount = paymentEntity?.amount ? paymentEntity.amount / 100 : null;
            paymentId = paymentEntity?.id;
            paymentMethod = paymentEntity?.method || "CARD";
        }

        if (bookingId && amount && Number(amount) > 0) {
            // Idempotency check: skip if paymentId already recorded or booking already fully paid
            if (paymentId) {
                const existingPay = await pool.query(
                    `SELECT 1 FROM booking_payments WHERE razorpay_payment_id = $1 LIMIT 1`,
                    [paymentId]
                );
                if (existingPay.rowCount) {
                    return res.status(200).json({ status: "ok", message: "Payment already recorded" });
                }
            }

            // Find service center id and due amount for this booking
            const bCheck = await pool.query(
                `SELECT service_center_id, due_amount, payment_status FROM service_bookings WHERE booking_id = $1`,
                [bookingId]
            );

            if (bCheck.rowCount) {
                const row = bCheck.rows[0];
                if (row.payment_status === "PAID" || Number(row.due_amount || 0) <= 0) {
                    return res.status(200).json({ status: "ok", message: "Booking already paid" });
                }

                const serviceCenterId = row.service_center_id;
                await recordBookingPayment({
                    serviceCenterId,
                    bookingId: Number(bookingId),
                    amount: Number(amount),
                    paymentMode: "ONLINE",
                    paymentMethod: String(paymentMethod || "ONLINE").toUpperCase(),
                    transactionReference: paymentId || `RZP_${Date.now()}`,
                });
                console.log(`[Razorpay Webhook] Successfully recorded online payment of ₹${amount} (${paymentMethod}) for booking #${bookingId}`);
            }
        }

        return res.status(200).json({ status: "ok" });
    } catch (error) {
        console.error("[Razorpay Webhook] Error processing webhook:", error);
        return res.status(500).json({ status: "error", message: error.message });
    }
};

/**
 * POST /api/payments/bookings/:bookingId/pay
 * In-app payment endpoint for customers to pay pending booking due amounts online.
 * Automatically marks service COMPLETED when paid, credits partner wallet, and notifies partner.
 */
export const payBookingDueAmount = async (req, res, next) => {
    try {
        const bookingId = Number(req.params.bookingId);
        if (!bookingId || bookingId <= 0) {
            return res.status(400).json({ status: "error", message: "Invalid bookingId" });
        }

        const bRes = await pool.query(
            `SELECT booking_id, service_center_id, due_amount, paid_amount, final_amount,
                    payment_status, booking_status
             FROM service_bookings
             WHERE booking_id = $1`,
            [bookingId]
        );

        if (!bRes.rowCount) {
            return res.status(404).json({ status: "error", message: "Booking not found" });
        }

        const booking = bRes.rows[0];
        const dueAmount = Number(booking.due_amount || 0);

        if (dueAmount <= 0) {
            return res.status(400).json({
                status: "error",
                message: "This booking has no pending due amount",
                data: {
                    bookingId,
                    dueAmount: 0,
                    paymentStatus: booking.payment_status,
                    bookingStatus: booking.booking_status,
                },
            });
        }

        const payAmount = req.body?.amount ? Number(req.body.amount) : dueAmount;
        if (payAmount <= 0 || payAmount > dueAmount) {
            return res.status(400).json({
                status: "error",
                message: `Payment amount (₹${payAmount}) must be between 1 and remaining due ₹${dueAmount}`,
            });
        }

        const transactionReference = req.body?.transactionReference || `APP_PAY_${Date.now()}`;
        const paymentMethod = req.body?.paymentMethod || "UPI";

        const result = await recordBookingPayment({
            serviceCenterId: booking.service_center_id,
            bookingId,
            amount: payAmount,
            paymentMode: "ONLINE",
            paymentMethod: String(paymentMethod).toUpperCase(),
            transactionReference,
        });

        return res.status(200).json({
            status: "success",
            message: "Payment processed successfully",
            data: result,
        });
    } catch (error) {
        return next(error);
    }
};

