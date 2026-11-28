import crypto from "node:crypto";
import pool from "../src/config/db.js";
import app from "../src/index.js";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function runTests() {
    console.log("=== STARTING COMPREHENSIVE SERVICE PARTNER BOOKINGS & WALLET TEST ===");

    const partnerUserId = 17; // Partner for service_center_id = 4
    const plainToken = "test_partner_token_bookings_" + Date.now();
    const tokenHash = hashToken(plainToken);

    // 1. Setup active session for partner
    await pool.query(
        `INSERT INTO auth_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '1 day')`,
        [partnerUserId, tokenHash]
    );
    console.log("✓ Created test auth session for partner userId:", partnerUserId);

    // Start local express listener for testing HTTP endpoints
    const server = app.listen(0);
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api`;
    console.log("✓ Test server running on port:", port);

    const headers = {
        Authorization: `Bearer ${plainToken}`,
        "Content-Type": "application/json",
    };

    try {
        // --- TEST 1: Bank Details GET (before adding) ---
        console.log("\n--- TEST 1: GET /api/service-partners/bank-details ---");
        const getBankRes1 = await fetch(`${baseUrl}/service-partners/bank-details`, { headers });
        const getBankData1 = await getBankRes1.json();
        console.log("Status:", getBankRes1.status, "isBankDetailsAdded:", getBankData1.data?.isBankDetailsAdded);

        // --- TEST 2: Bank Details POST (First time) ---
        console.log("\n--- TEST 2: POST /api/service-partners/bank-details ---");
        // Ensure clean state for bank details on service_center_id = 4
        await pool.query("DELETE FROM service_partner_bank_details WHERE service_center_id = 4");

        const postBankRes = await fetch(`${baseUrl}/service-partners/bank-details`, {
            method: "POST",
            headers,
            body: JSON.stringify({
                accountHolderName: "Ayush Bansal",
                accountNumber: "123456789012",
                confirmAccountNumber: "123456789012",
                bankName: "HDFC Bank",
                ifscCode: "HDFC0001234",
            }),
        });
        const postBankData = await postBankRes.json();
        console.log("Status:", postBankRes.status, "Message:", postBankData.message);
        if (postBankRes.status !== 201) throw new Error("Failed to post bank details: " + JSON.stringify(postBankData));

        // --- TEST 3: Bank Details POST (Second time - Must FAIL to prevent edit) ---
        console.log("\n--- TEST 3: POST /api/service-partners/bank-details (Edit attempt rejection) ---");
        const rePostBankRes = await fetch(`${baseUrl}/service-partners/bank-details`, {
            method: "POST",
            headers,
            body: JSON.stringify({
                accountHolderName: "Ayush Bansal Modified",
                accountNumber: "999999999999",
                confirmAccountNumber: "999999999999",
                bankName: "SBI",
                ifscCode: "SBIN0001234",
            }),
        });
        const rePostBankData = await rePostBankRes.json();
        console.log("Status:", rePostBankRes.status, "Message:", rePostBankData.message);
        if (rePostBankRes.status !== 400) throw new Error("Bank details edit should be rejected with 400!");
        console.log("✓ Edit attempt correctly rejected!");

        // --- TEST 4: Home Screen Bookings Overview ---
        console.log("\n--- TEST 4: GET /api/service-partners/home/bookings ---");
        const homeRes = await fetch(`${baseUrl}/service-partners/home/bookings`, { headers });
        const homeData = await homeRes.json();
        console.log("Status:", homeRes.status, "Message:", homeData.message);
        console.log("Last booking:", homeData.data?.lastBooking ? `${homeData.data.lastBooking.bookingNumber} (${homeData.data.lastBooking.bookingStatus})` : "None");
        console.log("Latest upcoming booking:", homeData.data?.latestUpcomingBooking ? `${homeData.data.latestUpcomingBooking.bookingNumber} (${homeData.data.latestUpcomingBooking.bookingStatus})` : "None");
        if (homeRes.status !== 200) throw new Error("Home bookings failed");

        // --- TEST 5: Previous Bookings List ---
        console.log("\n--- TEST 5: GET /api/service-partners/bookings/previous ---");
        const prevRes = await fetch(`${baseUrl}/service-partners/bookings/previous?page=1&limit=5`, { headers });
        const prevData = await prevRes.json();
        console.log("Status:", prevRes.status, "Count:", prevData.data?.bookings?.length, "Pagination:", prevData.data?.pagination);
        if (prevRes.status !== 200) throw new Error("Previous bookings failed");

        // --- TEST 6: Upcoming Bookings List ---
        console.log("\n--- TEST 6: GET /api/service-partners/bookings/upcoming ---");
        const upRes = await fetch(`${baseUrl}/service-partners/bookings/upcoming?page=1&limit=5`, { headers });
        const upData = await upRes.json();
        console.log("Status:", upRes.status, "Count:", upData.data?.bookings?.length, "Pagination:", upData.data?.pagination);
        if (upRes.status !== 200) throw new Error("Upcoming bookings failed");

        // Prepare a test booking for lifecycle testing
        const testBookingId = 6;
        console.log("\n--- TEST 7: GET /api/service-partners/bookings/" + testBookingId + " ---");
        const detailRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}`, { headers });
        const detailData = await detailRes.json();
        console.log("Status:", detailRes.status, "Booking:", detailData.data?.bookingNumber, "Status:", detailData.data?.bookingStatus);

        // --- TEST 8: Start Service ---
        console.log("\n--- TEST 8: POST /api/service-partners/bookings/" + testBookingId + "/start ---");
        // Reset booking to CONFIRMED for fresh test
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET booking_status = 'CONFIRMED', service_started_at = NULL, service_completed_at = NULL,
                 extra_amount = 0.00, extra_amount_reason = NULL, final_amount = 500.00,
                 paid_amount = 500.00, due_amount = 0.00, payment_status = 'PAID'
             WHERE booking_id = $1`,
            [testBookingId]
        );

        const startRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/start`, {
            method: "POST",
            headers,
        });
        const startData = await startRes.json();
        console.log("Status:", startRes.status, "Service status:", startData.data?.bookingStatus, "Started at:", startData.data?.timing?.serviceStartedAt);
        if (startData.data?.bookingStatus !== "IN_PROGRESS") throw new Error("Booking status should be IN_PROGRESS");

        // --- TEST 9: Finish Service with Extra Amount (₹200) ---
        console.log("\n--- TEST 9: POST /api/service-partners/bookings/" + testBookingId + "/finish with extra amount ---");
        // Base was 500, paid was 500, now adding 200 extra. Total = 700. Due = 200.
        const checklist = startData.data?.service?.serviceOption?.checklist || [];
        const finishRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers,
            body: JSON.stringify({
                extraAmount: 200,
                extraAmountReason: "Brake wire replacement & clutch tuning",
                completedChecklist: checklist,
            }),
        });
        const finishData = await finishRes.json();
        console.log("Status:", finishRes.status, "Message:", finishData.message);
        console.log("Pricing breakdown:", finishData.data?.booking?.pricing);
        console.log("Payment status:", finishData.data?.booking?.paymentStatus);
        console.log("Notification dispatch:", finishData.data?.notification);
        if (finishData.data?.booking?.pricing?.dueAmount !== 150) {
            throw new Error(`Expected dueAmount 150 but got ${finishData.data?.booking?.pricing?.dueAmount}`);
        }
        if (finishData.data?.booking?.pricing?.totalAmount !== 650) {
            throw new Error(`Expected totalAmount 650 but got ${finishData.data?.booking?.pricing?.totalAmount}`);
        }
        if (finishData.data?.booking?.paymentStatus !== "PARTIALLY_PAID") {
            throw new Error(`Expected paymentStatus PARTIALLY_PAID but got ${finishData.data?.booking?.paymentStatus}`);
        }

        // --- TEST 10: Customer Pays Remaining ₹150 ONLINE -> Partner Wallet Credited ---
        console.log("\n--- TEST 10: POST /api/service-partners/bookings/" + testBookingId + "/payment (ONLINE) ---");
        const payRes = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/payment`, {
            method: "POST",
            headers,
            body: JSON.stringify({
                amount: 150,
                paymentMode: "ONLINE",
                transactionReference: "TXN_ONLINE_TEST_999",
            }),
        });
        const payData = await payRes.json();
        console.log("Status:", payRes.status, "Message:", payData.message);
        console.log("New pricing:", payData.data?.pricing);
        console.log("New paymentStatus:", payData.data?.paymentStatus);
        if (payData.data?.pricing?.dueAmount !== 0) throw new Error("Due amount should be 0");
        if (payData.data?.paymentStatus !== "PAID") throw new Error("Payment status should be PAID");

        // --- TEST 11: Partner Wallet & Tagged Transactions ---
        console.log("\n--- TEST 11: GET /api/service-partners/wallet ---");
        const walletRes = await fetch(`${baseUrl}/service-partners/wallet`, { headers });
        const walletData = await walletRes.json();
        console.log("Status:", walletRes.status, "Balance:", walletData.data?.balance, "Bank:", walletData.data?.bankDetails);
        if (walletData.data?.balance <= 0) throw new Error("Wallet balance should be greater than 0 after online credit");

        console.log("\n--- TEST 12: GET /api/service-partners/wallet/transactions ---");
        const txRes = await fetch(`${baseUrl}/service-partners/wallet/transactions?tag=EXTRA_CHARGE_EARNING`, { headers });
        const txData = await txRes.json();
        console.log("Status:", txRes.status, "Filtered by tag count:", txData.data?.transactions?.length);
        console.log("First transaction:", txData.data?.transactions[0]);
        if (!txData.data?.transactions?.length) throw new Error("Expected at least 1 EXTRA_CHARGE_EARNING transaction");

        // --- TEST 13: Midnight Settlement Execution ---
        console.log("\n--- TEST 13: POST /api/service-partners/wallet/settle-now (Midnight settlement test) ---");
        const settleRes = await fetch(`${baseUrl}/service-partners/wallet/settle-now`, {
            method: "POST",
            headers,
        });
        const settleData = await settleRes.json();
        console.log("Status:", settleRes.status, "Settlement result:", settleData.data);
        if (!settleData.data?.success) throw new Error("Settlement failed: " + JSON.stringify(settleData));

        // Verify balance after settlement is 0
        const walletResAfter = await fetch(`${baseUrl}/service-partners/wallet`, { headers });
        const walletDataAfter = await walletResAfter.json();
        console.log("Wallet balance after midnight settlement:", walletDataAfter.data?.balance);
        if (walletDataAfter.data?.balance !== 0) throw new Error("Wallet balance should be 0 after settlement!");

        console.log("\n=======================================================");
        console.log("🎉 ALL TESTS PASSED SUCCESSFULLY! EVERYTHING WORKS!");
        console.log("=======================================================");
    } finally {
        server.close();
        await pool.end();
    }
}

runTests().catch((err) => {
    console.error("❌ TEST FAILED:", err);
    process.exit(1);
});
