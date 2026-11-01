import crypto from "node:crypto";
import pool from "../src/config/db.js";
import app from "../src/index.js";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function runLifecycleTests() {
    console.log("=== COMPREHENSIVE SERVICE PAYMENT LIFECYCLE TESTS ===");

    const partnerUserId = 17; // Partner for service_center_id = 4
    const plainToken = "test_partner_token_lifecycle_" + Date.now();
    const tokenHash = hashToken(plainToken);

    await pool.query(
        `INSERT INTO auth_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '1 day')`,
        [partnerUserId, tokenHash]
    );

    const server = app.listen(0);
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api`;

    const partnerHeaders = {
        Authorization: `Bearer ${plainToken}`,
        "Content-Type": "application/json",
    };

    try {
        const testBookingId = 6;

        // =========================================================================
        // SCENARIO 1: Prepaid booking, extra amount added, customer pays online via
        // customer pay endpoint (POST /api/payments/bookings/:id/pay)
        // =========================================================================
        console.log("\n--- SCENARIO 1: Extra amount added + Customer pays via App (Online) ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET booking_status = 'IN_PROGRESS', service_started_at = CURRENT_TIMESTAMP, service_completed_at = NULL,
                 extra_amount = 0.00, extra_amount_reason = NULL, final_amount = 500.00,
                 paid_amount = 500.00, due_amount = 0.00, payment_status = 'PAID', payment_mode = 'ONLINE'
             WHERE booking_id = $1`,
            [testBookingId]
        );

        // Partner finishes service and adds ₹200 extra amount (mode: ONLINE)
        const finishRes1 = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers: partnerHeaders,
            body: JSON.stringify({
                extraAmount: 200,
                extraAmountReason: "Engine flush and coolant top-up",
                paymentMode: "ONLINE",
            }),
        });
        const finishData1 = await finishRes1.json();
        console.log("Finish status:", finishRes1.status);
        console.log("Service status after finish (awaiting payment):", finishData1.data?.booking?.bookingStatus);
        console.log("Due amount to pay:", finishData1.data?.booking?.pricing?.dueAmount);
        console.log("QR Code generated:", Boolean(finishData1.data?.qrCode?.imageUrl));

        if (finishData1.data?.booking?.bookingStatus !== "IN_PROGRESS") {
            throw new Error(`Expected bookingStatus IN_PROGRESS while payment is due, got ${finishData1.data?.booking?.bookingStatus}`);
        }
        if (finishData1.data?.booking?.pricing?.dueAmount !== 150) {
            throw new Error(`Expected dueAmount 150, got ${finishData1.data?.booking?.pricing?.dueAmount}`);
        }

        // Partner polls QR payment status
        const qrStatusRes1 = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/qr-payment-status`, {
            headers: partnerHeaders,
        });
        const qrStatusData1 = await qrStatusRes1.json();
        console.log("Partner QR Status check before user pays:", qrStatusData1.data);
        if (qrStatusData1.data?.isPaid !== false) throw new Error("isPaid should be false before customer pays");

        // Customer pays remaining ₹150 via in-app payment endpoint
        console.log("Customer pays remaining ₹150 via POST /api/payments/bookings/6/pay...");
        const customerPayRes = await fetch(`${baseUrl}/payments/bookings/${testBookingId}/pay`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                amount: 150,
                transactionReference: "UPI_CUSTOMER_APP_TEST_123",
            }),
        });
        const customerPayData = await customerPayRes.json();
        console.log("Customer pay status:", customerPayRes.status, "Message:", customerPayData.message);
        console.log("New bookingStatus:", customerPayData.data?.booking?.bookingStatus);
        console.log("New paymentStatus:", customerPayData.data?.booking?.paymentStatus);
        console.log("New dueAmount:", customerPayData.data?.booking?.pricing?.dueAmount);

        if (customerPayData.data?.booking?.bookingStatus !== "COMPLETED") {
            throw new Error(`Expected bookingStatus COMPLETED after online pay, got ${customerPayData.data?.booking?.bookingStatus}`);
        }
        if (customerPayData.data?.booking?.paymentStatus !== "PAID") {
            throw new Error(`Expected paymentStatus PAID, got ${customerPayData.data?.booking?.paymentStatus}`);
        }
        if (customerPayData.data?.booking?.pricing?.dueAmount !== 0) {
            throw new Error(`Expected dueAmount 0, got ${customerPayData.data?.booking?.pricing?.dueAmount}`);
        }

        // Partner polls QR payment status again -> should now report isPaid: true, serviceStatus: COMPLETED
        const qrStatusRes2 = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/qr-payment-status`, {
            headers: partnerHeaders,
        });
        const qrStatusData2 = await qrStatusRes2.json();
        console.log("Partner QR Status check after user pays:", qrStatusData2.data);
        if (qrStatusData2.data?.isPaid !== true) throw new Error("isPaid should be true after payment");
        if (qrStatusData2.data?.serviceStatus !== "COMPLETED") throw new Error("serviceStatus should be COMPLETED");

        // =========================================================================
        // SCENARIO 2: Prepaid booking, extra amount added, partner collects cash
        // =========================================================================
        console.log("\n--- SCENARIO 2: Extra amount added + Cash collected directly by Partner ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET booking_status = 'IN_PROGRESS', service_started_at = CURRENT_TIMESTAMP, service_completed_at = NULL,
                 extra_amount = 0.00, extra_amount_reason = NULL, final_amount = 500.00,
                 paid_amount = 500.00, due_amount = 0.00, payment_status = 'PAID', payment_mode = 'ONLINE'
             WHERE booking_id = $1`,
            [testBookingId]
        );

        const finishCashRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers: partnerHeaders,
            body: JSON.stringify({
                extraAmount: 200,
                extraAmountReason: "Brake shoe replaced",
                paymentMode: "CASH",
                isCashCollected: true,
            }),
        });
        const finishCashData = await finishCashRes.json();
        console.log("Finish cash status:", finishCashRes.status);
        console.log("Service status after cash finish:", finishCashData.data?.booking?.bookingStatus);
        console.log("Payment status after cash finish:", finishCashData.data?.booking?.paymentStatus);
        console.log("Payment mode:", finishCashData.data?.booking?.paymentMode);
        console.log("Due amount:", finishCashData.data?.booking?.pricing?.dueAmount);
        console.log("Paid amount:", finishCashData.data?.booking?.pricing?.paidAmount);

        if (finishCashData.data?.booking?.bookingStatus !== "COMPLETED") {
            throw new Error(`Expected bookingStatus COMPLETED for cash collection, got ${finishCashData.data?.booking?.bookingStatus}`);
        }
        if (finishCashData.data?.booking?.paymentStatus !== "PAID") {
            throw new Error(`Expected paymentStatus PAID, got ${finishCashData.data?.booking?.paymentStatus}`);
        }
        if (finishCashData.data?.booking?.paymentMode !== "SPLIT") {
            throw new Error(`Expected paymentMode SPLIT (prepaid online + cash extra), got ${finishCashData.data?.booking?.paymentMode}`);
        }
        if (finishCashData.data?.booking?.pricing?.dueAmount !== 0) {
            throw new Error(`Expected dueAmount 0, got ${finishCashData.data?.booking?.pricing?.dueAmount}`);
        }

        // =========================================================================
        // SCENARIO 3: Pay Later booking (not paid at booking time), partner finishes
        // =========================================================================
        console.log("\n--- SCENARIO 3: Pay Later booking (0 paid at start), Partner collects cash ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET booking_status = 'IN_PROGRESS', service_started_at = CURRENT_TIMESTAMP, service_completed_at = NULL,
                 extra_amount = 0.00, extra_amount_reason = NULL, final_amount = 500.00,
                 paid_amount = 0.00, due_amount = 500.00, payment_status = 'PENDING', payment_mode = 'PAY_LATER'
             WHERE booking_id = $1`,
            [testBookingId]
        );

        const payLaterCashRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers: partnerHeaders,
            body: JSON.stringify({
                extraAmount: 0,
                paymentMode: "CASH",
                isCashCollected: true,
            }),
        });
        const payLaterCashData = await payLaterCashRes.json();
        console.log("Pay later cash finish status:", payLaterCashRes.status);
        console.log("Service status:", payLaterCashData.data?.booking?.bookingStatus);
        console.log("Payment status:", payLaterCashData.data?.booking?.paymentStatus);
        console.log("Payment mode:", payLaterCashData.data?.booking?.paymentMode);
        console.log("Due amount:", payLaterCashData.data?.booking?.pricing?.dueAmount);

        if (payLaterCashData.data?.booking?.bookingStatus !== "COMPLETED") {
            throw new Error(`Expected COMPLETED, got ${payLaterCashData.data?.booking?.bookingStatus}`);
        }
        if (payLaterCashData.data?.booking?.paymentStatus !== "PAID") {
            throw new Error(`Expected PAID, got ${payLaterCashData.data?.booking?.paymentStatus}`);
        }
        if (payLaterCashData.data?.booking?.paymentMode !== "CASH") {
            throw new Error(`Expected CASH, got ${payLaterCashData.data?.booking?.paymentMode}`);
        }

        // =========================================================================
        // SCENARIO 4: Prepaid booking, finished with NO extra amount
        // =========================================================================
        console.log("\n--- SCENARIO 4: Prepaid booking, finished with NO extra amount ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET booking_status = 'IN_PROGRESS', service_started_at = CURRENT_TIMESTAMP, service_completed_at = NULL,
                 extra_amount = 0.00, extra_amount_reason = NULL, final_amount = 500.00,
                 paid_amount = 500.00, due_amount = 0.00, payment_status = 'PAID', payment_mode = 'ONLINE'
             WHERE booking_id = $1`,
            [testBookingId]
        );

        const prepaidNoExtraRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers: partnerHeaders,
            body: JSON.stringify({
                extraAmount: 0,
            }),
        });
        const prepaidNoExtraData = await prepaidNoExtraRes.json();
        console.log("Prepaid no extra finish status:", prepaidNoExtraRes.status);
        console.log("Service status:", prepaidNoExtraData.data?.booking?.bookingStatus);
        console.log("Payment status:", prepaidNoExtraData.data?.booking?.paymentStatus);
        console.log("Due amount:", prepaidNoExtraData.data?.booking?.pricing?.dueAmount);

        if (prepaidNoExtraData.data?.booking?.bookingStatus !== "COMPLETED") {
            throw new Error(`Expected COMPLETED, got ${prepaidNoExtraData.data?.booking?.bookingStatus}`);
        }
        if (prepaidNoExtraData.data?.booking?.paymentStatus !== "PAID") {
            throw new Error(`Expected PAID, got ${prepaidNoExtraData.data?.booking?.paymentStatus}`);
        }
        if (prepaidNoExtraData.data?.booking?.pricing?.dueAmount !== 0) {
            throw new Error(`Expected dueAmount 0, got ${prepaidNoExtraData.data?.booking?.pricing?.dueAmount}`);
        }

        console.log("\n=======================================================");
        console.log("🎉 ALL SCENARIOS VERIFIED SUCCESSFULLY!");
        console.log("=======================================================");
    } finally {
        server.close();
        await pool.end();
    }
}

runLifecycleTests().catch((err) => {
    console.error("❌ TEST FAILED:", err);
    process.exit(1);
});

