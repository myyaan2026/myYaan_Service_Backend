import crypto from "node:crypto";
import pool from "../src/config/db.js";
import app from "../src/index.js";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function runTests() {
    console.log("=== STARTING SUB-SERVICE DISTANCE API TESTS ===");

    const partnerUserId = 17; // Partner for service_center_id = 4
    const plainToken = "test_token_distance_" + Date.now();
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

    try {
        // --- TEST 1: PUT /api/service-partners/services with subServices array specifying distances ---
        console.log("\n--- TEST 1: PUT /api/service-partners/services (subServices array with distances) ---");
        const putRes1 = await fetch(`${baseUrl}/service-partners/services`, {
            method: "PUT",
            headers,
            body: JSON.stringify({
                serviceId: 2,
                subServices: [
                    { subServiceId: 4 }, // WALK_IN: no distance
                    { subServiceId: 5, distanceKm: 15 }, // PICK_N_DROP: 15 km
                    { subServiceId: 6, distanceKm: 8 },  // HOME_SERVICE: 8 km
                ],
                vehicleTypes: ["BIKE"],
            }),
        });
        const putData1 = await putRes1.json();
        console.log("Status:", putRes1.status, "Message:", putData1.message);
        if (putRes1.status !== 200) throw new Error("PUT services failed: " + JSON.stringify(putData1));

        // --- TEST 2: GET /api/service-partners/services to verify distances ---
        console.log("\n--- TEST 2: GET /api/service-partners/services ---");
        const getRes = await fetch(`${baseUrl}/service-partners/services`, { headers });
        const getData = await getRes.json();
        const bikeService = getData.data.find((s) => s.serviceId === 2);
        console.log("Bike Service subServices:", bikeService.subServices.map(s => ({
            code: s.subServiceCode,
            requiresDistance: s.requiresDistance,
            distanceKm: s.distanceKm,
            isSelected: s.isSelected,
        })));
        console.log("homeServiceDistanceKm:", bikeService.homeServiceDistanceKm);
        console.log("pickNDropDistanceKm:", bikeService.pickNDropDistanceKm);

        const walkIn = bikeService.subServices.find(s => s.subServiceCode === "WALK_IN");
        const pickDrop = bikeService.subServices.find(s => s.subServiceCode === "PICK_N_DROP");
        const home = bikeService.subServices.find(s => s.subServiceCode === "HOME_SERVICE");

        if (walkIn.distanceKm !== null) throw new Error("WALK_IN distance should be null!");
        if (Number(pickDrop.distanceKm) !== 15) throw new Error(`PICK_N_DROP distance should be 15, got ${pickDrop.distanceKm}`);
        if (Number(home.distanceKm) !== 8) throw new Error(`HOME_SERVICE distance should be 8, got ${home.distanceKm}`);
        if (walkIn.requiresDistance !== false) throw new Error("WALK_IN requiresDistance should be false");
        if (pickDrop.requiresDistance !== true) throw new Error("PICK_N_DROP requiresDistance should be true");
        if (home.requiresDistance !== true) throw new Error("HOME_SERVICE requiresDistance should be true");
        console.log("✓ Sub-services distances verified successfully!");

        // --- TEST 3: PUT /api/service-partners/services with subServiceIds and homeServiceDistanceKm/pickNDropDistanceKm ---
        console.log("\n--- TEST 3: PUT /api/service-partners/services (subServiceIds + separate distance fields) ---");
        const putRes2 = await fetch(`${baseUrl}/service-partners/services`, {
            method: "PUT",
            headers,
            body: JSON.stringify({
                serviceId: 2,
                subServiceIds: [4, 5, 6],
                homeServiceDistanceKm: 12.5,
                pickNDropDistanceKm: 20,
            }),
        });
        const putData2 = await putRes2.json();
        console.log("Status:", putRes2.status, "Message:", putData2.message);
        if (putRes2.status !== 200) throw new Error("PUT services failed: " + JSON.stringify(putData2));

        // Verify with GET /api/service-partners/services/details
        const detailRes = await fetch(`${baseUrl}/service-partners/services/details?serviceId=2`, { headers });
        const detailData = await detailRes.json();
        const homeDetail = detailData.data.subServices.find(s => s.subServiceCode === "HOME_SERVICE");
        const pickDetail = detailData.data.subServices.find(s => s.subServiceCode === "PICK_N_DROP");
        console.log("Service Details home distance:", homeDetail.distanceKm, "pick & drop distance:", pickDetail.distanceKm);
        if (Number(homeDetail.distanceKm) !== 12.5) throw new Error(`Expected home distance 12.5, got ${homeDetail.distanceKm}`);
        if (Number(pickDetail.distanceKm) !== 20) throw new Error(`Expected pick distance 20, got ${pickDetail.distanceKm}`);
        console.log("✓ Separate distance fields verified successfully!");

        // --- TEST 4: PUT /api/service-partners/services using subServiceCode ---
        console.log("\n--- TEST 4: PUT /api/service-partners/services (using subServiceCode) ---");
        const putRes3 = await fetch(`${baseUrl}/service-partners/services`, {
            method: "PUT",
            headers,
            body: JSON.stringify({
                serviceId: 2,
                subServices: [
                    { subServiceCode: "WALK_IN" },
                    { subServiceCode: "PICK_N_DROP", distanceKm: 25 },
                    { subServiceCode: "HOME_SERVICE", distanceKm: 10 },
                ],
            }),
        });
        const putData3 = await putRes3.json();
        console.log("Status:", putRes3.status, "Message:", putData3.message);
        if (putRes3.status !== 200) throw new Error("PUT with subServiceCode failed: " + JSON.stringify(putData3));

        // --- TEST 5: Verify Home Services API (GET /api/service-partners/home/services) ---
        console.log("\n--- TEST 5: GET /api/service-partners/home/services ---");
        const homeRes = await fetch(`${baseUrl}/service-partners/home/services?serviceId=2`, { headers });
        const homeData = await homeRes.json();
        console.log("Home Service summary:", homeData.data.serviceTypeSummary);
        console.log("Home Service subServices:", homeData.data.subServices);
        console.log("Home Service homeServiceDistanceKm:", homeData.data.homeServiceDistanceKm);
        console.log("Home Service pickNDropDistanceKm:", homeData.data.pickNDropDistanceKm);
        if (Number(homeData.data.homeServiceDistanceKm) !== 10) throw new Error("Expected homeServiceDistanceKm 10");
        if (Number(homeData.data.pickNDropDistanceKm) !== 25) throw new Error("Expected pickNDropDistanceKm 25");
        console.log("✓ Home services API verified successfully!");

        // --- TEST 6: Invalid distance rejection (<= 0) ---
        console.log("\n--- TEST 6: Reject invalid distance (<= 0) ---");
        const invalidRes = await fetch(`${baseUrl}/service-partners/services`, {
            method: "PUT",
            headers,
            body: JSON.stringify({
                serviceId: 2,
                subServices: [
                    { subServiceId: 6, distanceKm: -5 },
                ],
            }),
        });
        const invalidData = await invalidRes.json();
        console.log("Status:", invalidRes.status, "Message:", invalidData.message);
        if (invalidRes.status !== 400) throw new Error("Negative distance should be rejected with 400!");
        console.log("✓ Invalid distance rejected correctly!");

        console.log("\n=======================================================");
        console.log("🎉 ALL SUB-SERVICE DISTANCE TESTS PASSED SUCCESSFULLY!");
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
