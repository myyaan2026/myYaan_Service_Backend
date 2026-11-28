import crypto from "node:crypto";
import pool from "../src/config/db.js";
import app from "../src/index.js";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function runPickupDropAndHomeTests() {
    console.log("=== PICK & DROP + HOME SERVICE FLOW TESTS ===");

    const partnerUserId = 17; // Partner for service_center_id = 4
    const plainToken = "test_partner_pickup_drop_" + Date.now();
    const tokenHash = hashToken(plainToken);

    await pool.query(
        `INSERT INTO auth_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '1 day')`,
        [partnerUserId, tokenHash]
    );

    const server = app.listen(0);
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api`;
    const headers = {
        Authorization: `Bearer ${plainToken}`,
        "Content-Type": "application/json",
    };

    const testBookingId = 6;

    // Save original sub_service_id and address_id so we can restore at the end
    const origRes = await pool.query(
        "SELECT sub_service_id, address_id FROM service_bookings WHERE booking_id = $1",
        [testBookingId]
    );
    const origSubServiceId = origRes.rows[0].sub_service_id;
    const origAddressId = origRes.rows[0].address_id;

    const subTypesRes = await pool.query(
        "SELECT sub_service_id, sub_service_code FROM service_sub_types WHERE sub_service_code IN ('HOME_SERVICE', 'PICK_N_DROP')"
    );
    const subTypeMap = Object.fromEntries(subTypesRes.rows.map((r) => [r.sub_service_code, r.sub_service_id]));

    const addrRes = await pool.query(
        "SELECT address_id FROM user_addresses WHERE latitude IS NOT NULL AND longitude IS NOT NULL LIMIT 1"
    );
    const sampleAddressId = addrRes.rows[0].address_id;

    const samplePhotos = {
        front: "med_front_test",
        back: "med_back_test",
        left: "med_left_test",
        right: "med_right_test",
    };

    try {
        // =========================================================================
        // 1. HOME_SERVICE FLOW
        // =========================================================================
        console.log("\n--- TEST 1: HOME_SERVICE Flow ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET sub_service_id = $2, address_id = $3,
                 booking_status = 'CONFIRMED', payment_status = 'PENDING', payment_mode = 'PAY_LATER',
                 partner_reached_at = NULL, vehicle_picked_at = NULL, pickup_photos = NULL,
                 service_started_at = NULL, service_work_completed_at = NULL,
                 vehicle_dropped_at = NULL, drop_photos = NULL, service_completed_at = NULL,
                 completed_checklist = '{}', extra_amount = 0.00, final_amount = 500.00,
                 paid_amount = 0.00, due_amount = 500.00
             WHERE booking_id = $1`,
            [testBookingId, subTypeMap.HOME_SERVICE, sampleAddressId]
        );

        const homeDetail = await (await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}`, { headers })).json();
        if (!homeDetail.data?.customerAddress?.latitude || !homeDetail.data?.customerAddress?.longitude) {
            throw new Error("Expected customerAddress with latitude and longitude");
        }
        if (homeDetail.data?.workflowStage !== "NAVIGATE_TO_CUSTOMER" || !homeDetail.data?.actions?.canReachLocation) {
            throw new Error(`Expected NAVIGATE_TO_CUSTOMER, got ${homeDetail.data?.workflowStage}`);
        }

        // Start before reaching location must fail
        const homeEarlyStart = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/start`, { method: "POST", headers });
        if (homeEarlyStart.status !== 400) throw new Error("Expected 400 starting HOME_SERVICE before reach-location");

        // Reach location without front/back photos must fail
        const homeBadReach = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/reach-location`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: { front: "only_front" } }),
        });
        if (homeBadReach.status !== 400) throw new Error("Expected 400 for HOME_SERVICE reach-location without back photo");

        // Reach location with only mandatory front & back photos (left/right optional)
        const homeReach = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/reach-location`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: { front: samplePhotos.front, back: samplePhotos.back } }),
        });
        const homeReachData = await homeReach.json();
        if (homeReach.status !== 200 || homeReachData.data?.workflowStage !== "REACHED_LOCATION") {
            throw new Error("Expected REACHED_LOCATION after reach-location");
        }

        // Start & finish
        const homeStart = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/start`, { method: "POST", headers });
        if (homeStart.status !== 200) throw new Error("Expected HOME_SERVICE start to succeed");

        const checklist = homeDetail.data?.service?.serviceOption?.checklist || [];
        const homeBadFinish = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers,
            body: JSON.stringify({ paymentMode: "CASH", isCashCollected: true, completedChecklist: checklist }),
        });
        if (homeBadFinish.status !== 400) throw new Error("Expected 400 for HOME_SERVICE finish without front/back photos");

        const homeFinish = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers,
            body: JSON.stringify({
                paymentMode: "CASH",
                isCashCollected: true,
                completedChecklist: checklist,
                photos: { front: samplePhotos.front, back: samplePhotos.back },
            }),
        });
        const homeFinishData = await homeFinish.json();
        if (homeFinish.status !== 200 || homeFinishData.data?.booking?.bookingStatus !== "COMPLETED") {
            throw new Error("Expected HOME_SERVICE finish to complete booking");
        }
        console.log("✓ HOME_SERVICE flow passed!");

        // =========================================================================
        // 2. PICK_N_DROP FLOW (Pay Later + Extra Amount + Drop + Online Payment)
        // =========================================================================
        console.log("\n--- TEST 2: PICK_N_DROP Flow (ONLINE drop payment) ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET sub_service_id = $2, address_id = $3,
                 booking_status = 'CONFIRMED', payment_status = 'PENDING', payment_mode = 'PAY_LATER',
                 partner_reached_at = NULL, vehicle_picked_at = NULL, pickup_photos = NULL,
                 service_started_at = NULL, service_work_completed_at = NULL,
                 vehicle_dropped_at = NULL, drop_photos = NULL, service_completed_at = NULL,
                 completed_checklist = '{}', extra_amount = 0.00, final_amount = 500.00,
                 paid_amount = 0.00, due_amount = 500.00
             WHERE booking_id = $1`,
            [testBookingId, subTypeMap.PICK_N_DROP, sampleAddressId]
        );

        // Cannot start directly
        const pndEarlyStart = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/start`, { method: "POST", headers });
        if (pndEarlyStart.status !== 400) throw new Error("Expected 400 starting PICK_N_DROP before pickup");

        // Reach pickup location
        const pndReach = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/reach-location`, { method: "POST", headers });
        if (pndReach.status !== 200) throw new Error("Expected reach-location 200");

        // Pickup without mandatory front/back photos must fail
        const pndBadPickup = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/pickup`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: { front: "a", left: "c" } }),
        });
        if (pndBadPickup.status !== 400) throw new Error("Expected 400 when back photo missing on pickup");

        // Pickup with mandatory front & back photos (left/right optional)
        const pndPickup = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/pickup`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: { front: samplePhotos.front, back: samplePhotos.back } }),
        });
        const pndPickupData = await pndPickup.json();
        if (pndPickup.status !== 200 || pndPickupData.data?.workflowStage !== "VEHICLE_PICKED") {
            throw new Error(`Expected VEHICLE_PICKED, got ${pndPickupData.data?.workflowStage}`);
        }

        // Start service
        const pndStart = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/start`, { method: "POST", headers });
        if (pndStart.status !== 200) throw new Error("Expected PICK_N_DROP start 200");

        // Finish service work (adds ₹150 extra) -> must remain IN_PROGRESS (READY_FOR_DROP)
        const pndFinish = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/finish`, {
            method: "POST",
            headers,
            body: JSON.stringify({ extraAmount: 150, extraAmountReason: "Chain sprocket", completedChecklist: checklist }),
        });
        const pndFinishData = await pndFinish.json();
        if (pndFinish.status !== 200 || pndFinishData.data?.booking?.bookingStatus !== "IN_PROGRESS") {
            throw new Error(`Expected IN_PROGRESS after PICK_N_DROP finish, got ${pndFinishData.data?.booking?.bookingStatus}`);
        }
        if (pndFinishData.data?.booking?.workflowStage !== "READY_FOR_DROP") {
            throw new Error(`Expected READY_FOR_DROP, got ${pndFinishData.data?.booking?.workflowStage}`);
        }

        // Recording payment before drop must fail
        const pndEarlyPay = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/payment`, {
            method: "POST",
            headers,
            body: JSON.stringify({ amount: 650, paymentMode: "CASH" }),
        });
        if (pndEarlyPay.status !== 400) throw new Error("Expected 400 recording payment before drop");

        // Drop without mandatory front/back photos must fail
        const pndBadDrop = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/drop`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: { front: "a" }, paymentMode: "ONLINE" }),
        });
        if (pndBadDrop.status !== 400) throw new Error("Expected 400 when back photo missing on drop");

        // Drop with mandatory front & back photos + ONLINE -> generates QR, stays IN_PROGRESS until paid
        const pndDropOnline = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/drop`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: { front: samplePhotos.front, back: samplePhotos.back }, paymentMode: "ONLINE" }),
        });
        const pndDropOnlineData = await pndDropOnline.json();
        if (pndDropOnline.status !== 200 || pndDropOnlineData.data?.booking?.bookingStatus !== "IN_PROGRESS") {
            throw new Error("Expected IN_PROGRESS while awaiting online drop payment");
        }
        if (!pndDropOnlineData.data?.qrCode?.imageUrl) {
            throw new Error("Expected QR code generated on ONLINE drop");
        }

        // Customer pays online -> now COMPLETED
        const payRes = await fetch(`${baseUrl}/payments/bookings/${testBookingId}/pay`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amount: 650, transactionReference: "UPI_DROP_TEST_1" }),
        });
        const payData = await payRes.json();
        if (payRes.status !== 200 || payData.data?.booking?.bookingStatus !== "COMPLETED") {
            throw new Error("Expected COMPLETED after customer pays online drop due");
        }
        console.log("✓ PICK_N_DROP ONLINE flow passed!");

        // =========================================================================
        // 3. PICK_N_DROP FLOW (CASH on drop)
        // =========================================================================
        console.log("\n--- TEST 3: PICK_N_DROP Flow (CASH on drop) ---");
        await pool.query("DELETE FROM partner_wallet_transactions WHERE booking_id = $1", [testBookingId]);
        await pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [testBookingId]);
        await pool.query(
            `UPDATE service_bookings
             SET booking_status = 'IN_PROGRESS', payment_status = 'PENDING', payment_mode = 'PAY_LATER',
                 partner_reached_at = CURRENT_TIMESTAMP, vehicle_picked_at = CURRENT_TIMESTAMP,
                 service_started_at = CURRENT_TIMESTAMP, service_work_completed_at = CURRENT_TIMESTAMP,
                 vehicle_dropped_at = NULL, drop_photos = NULL, service_completed_at = NULL,
                 extra_amount = 0.00, final_amount = 500.00, paid_amount = 0.00, due_amount = 500.00
             WHERE booking_id = $1`,
            [testBookingId]
        );

        const pndDropCash = await fetch(`${baseUrl}/service-partners/bookings/${testBookingId}/drop`, {
            method: "POST",
            headers,
            body: JSON.stringify({ photos: samplePhotos, paymentMode: "CASH", isCashCollected: true }),
        });
        const pndDropCashData = await pndDropCash.json();
        if (pndDropCash.status !== 200 || pndDropCashData.data?.booking?.bookingStatus !== "COMPLETED" || pndDropCashData.data?.booking?.paymentStatus !== "PAID") {
            throw new Error("Expected COMPLETED and PAID immediately on CASH drop");
        }
        console.log("✓ PICK_N_DROP CASH flow passed!");

        console.log("\n🎉 ALL PICK & DROP + HOME SERVICE TESTS PASSED!");
    } finally {
        await pool.query(
            "UPDATE service_bookings SET sub_service_id = $2, address_id = $3 WHERE booking_id = $1",
            [testBookingId, origSubServiceId, origAddressId]
        );
        server.close();
        await pool.end();
    }
}

runPickupDropAndHomeTests().catch((err) => {
    console.error("❌ TEST FAILED:", err);
    process.exit(1);
});
