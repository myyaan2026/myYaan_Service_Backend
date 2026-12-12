import pool from "../../../config/db.js";
import { sendFcmNotificationToUser, sendFcmNotificationToPartner } from "../../../utils/fcmNotification.js";
import { creditPartnerWallet, debitPartnerWallet } from "../wallet/servicePartnerWalletModel.js";
import { createDynamicUpiQrCode, fetchRazorpayQrCodePayments } from "../../../utils/razorpay.js";

const BOOKING_SELECT_SQL = `
    SELECT sb.booking_id, sb.booking_number, sb.booking_date, sb.booking_time_slot,
           sb.slot_start_time, sb.slot_end_time,
           sb.booking_status, sb.payment_status, sb.payment_mode,
           sb.base_price, sb.delivery_charge, sb.discount_amount, sb.commission_amount,
           sb.extra_amount, sb.extra_amount_reason, sb.final_amount,
           sb.paid_amount, sb.due_amount,
           sb.service_started_at, sb.service_completed_at, sb.completed_checklist,
           sb.partner_reached_at, sb.vehicle_picked_at, sb.pickup_photos,
           sb.service_work_completed_at, sb.vehicle_dropped_at, sb.drop_photos,
           sb.created_at,
           u.user_id AS customer_user_id, u.mobile AS customer_mobile,
           up.first_name, up.last_name, up.profile_pic_url,
           COALESCE(up.profile_pic_media_code, up.profile_pic_id::text) AS profile_pic_id,
           ua.address_id, ua.address_label, ua.tag AS address_tag, ua.tag_details AS address_tag_details,
           ua.house_number, ua.address_line_1, ua.address_line_2, ua.landmark,
           ua.city, ua.state, ua.pincode,
           ua.latitude AS address_latitude, ua.longitude AS address_longitude,
           uvd.vehicle_number, uvd.vehicle_type,
           COALESCE(bc.company_name, cc.company_name) AS company_name,
           COALESCE(bc.logo_media_code, cc.logo_media_code, bc.logo_media_id::text, cc.logo_media_id::text) AS company_logo_media_id,
           COALESCE(bc.logo_url, cc.logo_url) AS company_logo_url,
           COALESCE(bm.model_name, cm.model_name) AS model_name,
           COALESCE(bm.image_media_code, cm.image_media_code, bm.image_media_id::text, cm.image_media_id::text) AS model_image_media_id,
           COALESCE(bm.image_url, cm.image_url) AS model_image_url,
           st.service_id, st.service_name, st.service_code,
           sst.sub_service_id, sst.sub_service_code, sst.sub_service_name,
           scs.distance_km AS sub_service_distance_km,
           so.service_option_id, so.service_option_code, so.service_option_name,
           so.checklist
    FROM service_bookings sb
    JOIN users u ON u.user_id = sb.user_id
    LEFT JOIN user_profiles up ON up.user_id = u.user_id
    LEFT JOIN user_vehicle_details uvd ON uvd.vehicle_id = sb.vehicle_id
    LEFT JOIN bike_companies bc ON bc.bike_company_id = uvd.bike_company_id
    LEFT JOIN bike_models bm ON bm.bike_model_id = uvd.bike_model_id
    LEFT JOIN car_companies cc ON cc.car_company_id = uvd.car_company_id
    LEFT JOIN car_models cm ON cm.car_model_id = uvd.car_model_id
    LEFT JOIN service_types st ON st.service_id = sb.service_id
    LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
    LEFT JOIN service_center_sub_services scs ON scs.service_center_id = sb.service_center_id
         AND scs.service_id = sb.service_id AND scs.sub_service_id = sb.sub_service_id
    LEFT JOIN service_options so ON so.service_option_id = sb.service_option_id
    LEFT JOIN user_addresses ua ON ua.address_id = sb.address_id
`;

const validateVehiclePhotos = (photos = {}) => {
    const src = photos && typeof photos === "object" ? photos : {};
    const normalized = {
        front: String(src.front || "").trim(),
        back: String(src.back || "").trim(),
        left: String(src.left || src.leftSide || "").trim() || null,
        right: String(src.right || src.rightSide || "").trim() || null,
    };
    const missing = ["front", "back"].filter((key) => !normalized[key]);
    if (missing.length > 0) {
        const error = new Error(
            `Front and back vehicle photos are mandatory. Missing: ${missing.join(", ")}`
        );
        error.statusCode = 400;
        throw error;
    }
    return normalized;
};

const computeBookingWorkflow = ({
    bookingStatus,
    subServiceCode,
    dueAmount,
    partnerReachedAt,
    vehiclePickedAt,
    serviceWorkCompletedAt,
    vehicleDroppedAt,
    checklist,
}) => {
    const baseActions = {
        canReachLocation: false,
        canPickupVehicle: false,
        canStartService: false,
        canCompleteService: false,
        canDropVehicle: false,
        canRecordPayment: false,
        requiresArrivalPhotos: subServiceCode === "HOME_SERVICE",
        requiresPickupPhotos: subServiceCode === "PICK_N_DROP",
        requiresDropPhotos: ["HOME_SERVICE", "PICK_N_DROP"].includes(subServiceCode),
        requiresChecklistCompletion: checklist.length > 0,
    };

    if (bookingStatus === "CANCELLED") {
        return { workflowStage: "CANCELLED", actions: baseActions };
    }

    if (bookingStatus === "COMPLETED") {
        return {
            workflowStage: dueAmount > 0 ? "AWAITING_PAYMENT" : "COMPLETED",
            actions: {
                ...baseActions,
                canRecordPayment: dueAmount > 0,
            },
        };
    }

    if (subServiceCode === "HOME_SERVICE") {
        if (["PENDING", "CONFIRMED"].includes(bookingStatus)) {
            if (!partnerReachedAt) {
                return {
                    workflowStage: "NAVIGATE_TO_CUSTOMER",
                    actions: { ...baseActions, canReachLocation: true },
                };
            }
            return {
                workflowStage: "REACHED_LOCATION",
                actions: { ...baseActions, canStartService: true },
            };
        }
        if (serviceWorkCompletedAt && dueAmount > 0) {
            return {
                workflowStage: "AWAITING_PAYMENT",
                actions: {
                    ...baseActions,
                    canRecordPayment: true,
                },
            };
        }
        return {
            workflowStage: "SERVICE_IN_PROGRESS",
            actions: {
                ...baseActions,
                canCompleteService: true,
                canRecordPayment: dueAmount > 0,
            },
        };
    }

    if (subServiceCode === "PICK_N_DROP") {
        if (["PENDING", "CONFIRMED"].includes(bookingStatus)) {
            if (!partnerReachedAt) {
                return {
                    workflowStage: "NAVIGATE_TO_PICKUP",
                    actions: { ...baseActions, canReachLocation: true },
                };
            }
            if (!vehiclePickedAt) {
                return {
                    workflowStage: "REACHED_PICKUP",
                    actions: { ...baseActions, canPickupVehicle: true },
                };
            }
            return {
                workflowStage: "VEHICLE_PICKED",
                actions: { ...baseActions, canStartService: true },
            };
        }
        if (!serviceWorkCompletedAt) {
            return {
                workflowStage: "SERVICE_IN_PROGRESS",
                actions: { ...baseActions, canCompleteService: true },
            };
        }
        if (!vehicleDroppedAt) {
            return {
                workflowStage: "READY_FOR_DROP",
                actions: { ...baseActions, canDropVehicle: true },
            };
        }
        return {
            workflowStage: "AWAITING_DROP_PAYMENT",
            actions: {
                ...baseActions,
                canRecordPayment: dueAmount > 0,
            },
        };
    }

    // WALK_IN (default)
    if (["PENDING", "CONFIRMED"].includes(bookingStatus)) {
        return {
            workflowStage: "BOOKING_CONFIRMED",
            actions: { ...baseActions, canStartService: true },
        };
    }
    if (serviceWorkCompletedAt && dueAmount > 0) {
        return {
            workflowStage: "AWAITING_PAYMENT",
            actions: {
                ...baseActions,
                canRecordPayment: true,
            },
        };
    }
    return {
        workflowStage: "SERVICE_IN_PROGRESS",
        actions: {
            ...baseActions,
            canCompleteService: true,
            canRecordPayment: dueAmount > 0,
        },
    };
};

export const formatBookingRow = (row) => {
    const checklist = Array.isArray(row.checklist) ? row.checklist : [];
    const completedChecklist = Array.isArray(row.completed_checklist) ? row.completed_checklist : [];
    const dueAmount = row.payment_status === "PAID"
        ? 0
        : Number(row.due_amount !== null && row.due_amount !== undefined ? row.due_amount : row.final_amount);
    const { workflowStage, actions } = computeBookingWorkflow({
        bookingStatus: row.booking_status,
        subServiceCode: row.sub_service_code,
        dueAmount,
        partnerReachedAt: row.partner_reached_at,
        vehiclePickedAt: row.vehicle_picked_at,
        serviceWorkCompletedAt: row.service_work_completed_at,
        vehicleDroppedAt: row.vehicle_dropped_at,
        checklist,
    });

    const fullAddress = [
        row.house_number,
        row.address_line_1,
        row.address_line_2,
        row.landmark,
        row.city,
        row.state,
        row.pincode,
    ].filter(Boolean).join(", ");

    return {
        bookingId: Number(row.booking_id),
        bookingNumber: row.booking_number,
        bookingDate: row.booking_date instanceof Date ? row.booking_date.toISOString().split("T")[0] : String(row.booking_date).split("T")[0],
        bookingTimeSlot: row.booking_time_slot,
        slotStartTime: row.slot_start_time,
        slotEndTime: row.slot_end_time,
        bookingStatus: row.booking_status,
        workflowStage,
        paymentStatus: row.payment_status,
        paymentMode: row.payment_mode,
        actions,
        customer: {
            userId: Number(row.customer_user_id),
            name: [row.first_name, row.last_name].filter(Boolean).join(" ").trim() || "Customer",
            mobile: row.customer_mobile,
            profilePicId: row.profile_pic_id || null,
            profilePicUrl: row.profile_pic_url || null,
        },
        customerAddress: row.address_id ? {
            addressId: Number(row.address_id),
            label: row.address_label || null,
            tag: row.address_tag || null,
            tagDetails: row.address_tag_details || null,
            houseNumber: row.house_number || null,
            addressLine1: row.address_line_1 || null,
            addressLine2: row.address_line_2 || null,
            landmark: row.landmark || null,
            city: row.city || null,
            state: row.state || null,
            pincode: row.pincode || null,
            fullAddress: fullAddress || null,
            latitude: row.address_latitude !== null && row.address_latitude !== undefined ? Number(row.address_latitude) : null,
            longitude: row.address_longitude !== null && row.address_longitude !== undefined ? Number(row.address_longitude) : null,
        } : null,
        vehicle: {
            vehicleType: row.vehicle_type || null,
            vehicleNumber: row.vehicle_number || null,
            companyName: row.company_name || null,
            companyLogoMediaId: row.company_logo_media_id || null,
            companyLogoUrl: row.company_logo_url || null,
            modelName: row.model_name || null,
            modelImageMediaId: row.model_image_media_id || null,
            modelImageUrl: row.model_image_url || null,
        },
        service: {
            serviceId: Number(row.service_id),
            serviceName: row.service_name,
            serviceCode: row.service_code,
            completedChecklist,
            subService: row.sub_service_id ? {
                subServiceId: Number(row.sub_service_id),
                subServiceCode: row.sub_service_code,
                subServiceName: row.sub_service_name,
                requiresDistance: ["HOME_SERVICE", "PICK_N_DROP"].includes(row.sub_service_code),
                distanceKm: row.sub_service_distance_km ? Number(row.sub_service_distance_km) : null,
            } : null,
            serviceOption: row.service_option_id ? {
                serviceOptionId: Number(row.service_option_id),
                serviceOptionCode: row.service_option_code || null,
                serviceOptionName: row.service_option_name,
                checklist,
            } : null,
        },
        pricing: {
            basePrice: Number(row.base_price || 0),
            deliveryCharge: Number(row.delivery_charge || 0),
            discountAmount: Number(row.discount_amount || 0),
            commissionAmount: Number(row.commission_amount || 0),
            extraAmount: Number(row.extra_amount || 0),
            extraAmountReason: row.extra_amount_reason || null,
            totalAmount: Number(row.final_amount || 0),
            paidAmount: Number(row.paid_amount || 0) > 0
                ? Number(row.paid_amount)
                : (row.payment_status === "PAID" ? Number(row.final_amount || 0) : 0),
            dueAmount,
        },
        pickupPhotos: row.pickup_photos || null,
        dropPhotos: row.drop_photos || null,
        timing: {
            partnerReachedAt: row.partner_reached_at || null,
            vehiclePickedAt: row.vehicle_picked_at || null,
            serviceStartedAt: row.service_started_at || null,
            serviceWorkCompletedAt: row.service_work_completed_at || null,
            vehicleDroppedAt: row.vehicle_dropped_at || null,
            serviceCompletedAt: row.service_completed_at || null,
            createdAt: row.created_at,
        },
    };
};

/**
 * Returns Home screen bookings overview:
 * - lastBooking: last previous / completed / cancelled booking
 * - latestUpcomingBooking: nearest upcoming or in-progress booking
 */
export const getPartnerHomeBookingsOverview = async ({ serviceCenterId }) => {
    // 1. Last completed or previous booking
    const lastBookingResult = await pool.query(
        `${BOOKING_SELECT_SQL}
         WHERE sb.service_center_id = $1
           AND (sb.booking_status IN ('COMPLETED', 'CANCELLED')
                OR (sb.booking_date < CURRENT_DATE AND sb.booking_status NOT IN ('IN_PROGRESS')))
         ORDER BY sb.booking_date DESC, sb.slot_end_time DESC, sb.booking_id DESC
         LIMIT 1`,
        [serviceCenterId]
    );

    // 2. Latest upcoming booking (CONFIRMED, IN_PROGRESS, or scheduled PENDING)
    const upcomingResult = await pool.query(
        `${BOOKING_SELECT_SQL}
         WHERE sb.service_center_id = $1
           AND sb.booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'PENDING')
           AND (sb.booking_date >= CURRENT_DATE OR sb.booking_status = 'IN_PROGRESS')
         ORDER BY (CASE WHEN sb.booking_status = 'IN_PROGRESS' THEN 0 ELSE 1 END),
                  sb.booking_date ASC, sb.slot_start_time ASC, sb.booking_id ASC
         LIMIT 1`,
        [serviceCenterId]
    );

    return {
        lastBooking: lastBookingResult.rowCount ? formatBookingRow(lastBookingResult.rows[0]) : null,
        latestUpcomingBooking: upcomingResult.rowCount ? formatBookingRow(upcomingResult.rows[0]) : null,
    };
};

/**
 * Returns list of previous bookings (COMPLETED, CANCELLED, or past dates).
 */
export const getPartnerPreviousBookings = async ({ serviceCenterId, page = 1, limit = 20 }) => {
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM service_bookings
         WHERE service_center_id = $1
           AND (booking_status IN ('COMPLETED', 'CANCELLED')
                OR (booking_date < CURRENT_DATE AND booking_status NOT IN ('IN_PROGRESS')))`,
        [serviceCenterId]
    );
    const total = countResult.rows[0]?.total || 0;

    const result = await pool.query(
        `${BOOKING_SELECT_SQL}
         WHERE sb.service_center_id = $1
           AND (sb.booking_status IN ('COMPLETED', 'CANCELLED')
                OR (sb.booking_date < CURRENT_DATE AND sb.booking_status NOT IN ('IN_PROGRESS')))
         ORDER BY sb.booking_date DESC, sb.slot_end_time DESC, sb.booking_id DESC
         LIMIT $2 OFFSET $3`,
        [serviceCenterId, limitNum, offset]
    );

    return {
        bookings: result.rows.map(formatBookingRow),
        pagination: {
            page: pageNum,
            limit: limitNum,
            total,
            totalPages: Math.ceil(total / limitNum) || 1,
        },
    };
};

/**
 * Returns list of upcoming bookings (CONFIRMED, IN_PROGRESS, PENDING with future dates).
 */
export const getPartnerUpcomingBookings = async ({ serviceCenterId, page = 1, limit = 20 }) => {
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM service_bookings
         WHERE service_center_id = $1
           AND booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'PENDING')
           AND (booking_date >= CURRENT_DATE OR booking_status = 'IN_PROGRESS')`,
        [serviceCenterId]
    );
    const total = countResult.rows[0]?.total || 0;

    const result = await pool.query(
        `${BOOKING_SELECT_SQL}
         WHERE sb.service_center_id = $1
           AND sb.booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'PENDING')
           AND (sb.booking_date >= CURRENT_DATE OR sb.booking_status = 'IN_PROGRESS')
         ORDER BY (CASE WHEN sb.booking_status = 'IN_PROGRESS' THEN 0 ELSE 1 END),
                  sb.booking_date ASC, sb.slot_start_time ASC, sb.booking_id ASC
         LIMIT $2 OFFSET $3`,
        [serviceCenterId, limitNum, offset]
    );

    return {
        bookings: result.rows.map(formatBookingRow),
        pagination: {
            page: pageNum,
            limit: limitNum,
            total,
            totalPages: Math.ceil(total / limitNum) || 1,
        },
    };
};

/**
 * Returns full details of a specific booking.
 */
export const getPartnerBookingDetails = async ({ serviceCenterId, bookingId }) => {
    const result = await pool.query(
        `${BOOKING_SELECT_SQL}
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!result.rowCount) return null;

    const formatted = formatBookingRow(result.rows[0]);

    // Fetch detailed payment transactions history for this booking
    const paymentsResult = await pool.query(
        `SELECT payment_id AS "paymentId",
                razorpay_payment_id AS "razorpayPaymentId",
                razorpay_order_id AS "razorpayOrderId",
                gateway,
                amount,
                currency,
                status,
                payment_method AS "rawPaymentMethod",
                notes,
                created_at AS "createdAt"
         FROM booking_payments
         WHERE booking_id = $1
         ORDER BY payment_id ASC`,
        [bookingId]
    );

    let totalPaidOnline = 0;
    let totalPaidCash = 0;

    const formattedPaymentHistory = paymentsResult.rows.map((p) => {
        const amt = Number(p.amount || 0);
        const isCash = String(p.gateway).toUpperCase() === "CASH" ||
                       String(p.rawPaymentMethod).toUpperCase() === "CASH";
        const paymentMode = isCash ? "CASH" : "ONLINE";

        if (p.status === "PAID") {
            if (isCash) totalPaidCash += amt;
            else totalPaidOnline += amt;
        }

        // Clean company standard payment method: UPI, CARD, NETBANKING, WALLET, CASH
        let paymentMethod = "OTHER";
        const raw = String(p.rawPaymentMethod || "").toLowerCase();
        if (isCash) paymentMethod = "CASH";
        else if (raw.includes("upi")) paymentMethod = "UPI";
        else if (raw.includes("card") || raw.includes("debit") || raw.includes("credit")) paymentMethod = "CARD";
        else if (raw.includes("netbanking") || raw.includes("nb")) paymentMethod = "NETBANKING";
        else if (raw.includes("wallet")) paymentMethod = "WALLET";
        else if (raw) paymentMethod = raw.toUpperCase();
        else paymentMethod = isCash ? "CASH" : "ONLINE";

        // Payment transaction reference / ID
        const paymentTxnId = p.razorpayPaymentId ||
                             p.notes?.transactionReference ||
                             p.notes?.paymentId ||
                             (isCash ? `CASH_${p.paymentId}` : `TXN_${p.paymentId}`);

        return {
            paymentId: Number(p.paymentId),
            paymentTxnId,
            razorpayPaymentId: p.razorpayPaymentId || null,
            razorpayOrderId: p.razorpayOrderId || null,
            amount: amt,
            currency: p.currency || "INR",
            status: p.status,
            gateway: p.gateway || (isCash ? "CASH" : "ONLINE"),
            paymentMode, // ONLINE or CASH
            paymentMethod, // CARD, UPI, NETBANKING, CASH, WALLET
            notes: p.notes || null,
            createdAt: p.createdAt,
        };
    });

    const paymentSummary = {
        paymentStatus: formatted.paymentStatus,
        paymentMode: formatted.paymentMode, // ONLINE, CASH, or SPLIT
        totalAmount: formatted.pricing.totalAmount,
        paidAmount: formatted.pricing.paidAmount,
        dueAmount: formatted.pricing.dueAmount,
        paidOnline: Number(totalPaidOnline.toFixed(2)),
        paidCash: Number(totalPaidCash.toFixed(2)),
        paymentsCount: formattedPaymentHistory.length,
        primaryPaymentMethod: formattedPaymentHistory.length > 1
            ? (formatted.paymentMode === "SPLIT"
                ? `SPLIT (${formattedPaymentHistory.map(p => p.paymentMethod).filter((v, i, a) => a.indexOf(v) === i).join(" + ")})`
                : formattedPaymentHistory.map(p => p.paymentMethod).filter((v, i, a) => a.indexOf(v) === i).join(", "))
            : (formattedPaymentHistory[0]?.paymentMethod || formatted.paymentMode),
        latestPaymentTxnId: formattedPaymentHistory[formattedPaymentHistory.length - 1]?.paymentTxnId || null,
    };

    return {
        ...formatted,
        pricing: {
            ...formatted.pricing,
            paidOnline: Number(totalPaidOnline.toFixed(2)),
            paidCash: Number(totalPaidCash.toFixed(2)),
        },
        paymentSummary,
        paymentHistory: formattedPaymentHistory,
    };
};

/**
 * Mark that the service partner has reached the customer's location (HOME_SERVICE or PICK_N_DROP).
 */
export const markPartnerReachedLocation = async ({ serviceCenterId, bookingId, photos = null }) => {
    const check = await pool.query(
        `SELECT sb.booking_id, sb.booking_number, sb.booking_status, sb.user_id,
                sb.partner_reached_at, sst.sub_service_code, sc.service_center_name
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!check.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = check.rows[0];
    if (!["HOME_SERVICE", "PICK_N_DROP"].includes(booking.sub_service_code)) {
        const error = new Error("Reach location is only applicable for Home Service or Pick & Drop bookings");
        error.statusCode = 400;
        throw error;
    }
    if (["COMPLETED", "CANCELLED"].includes(booking.booking_status)) {
        const error = new Error(`Cannot mark location reached for a ${booking.booking_status.toLowerCase()} booking`);
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status === "IN_PROGRESS") {
        const error = new Error("Service is already in progress");
        error.statusCode = 400;
        throw error;
    }

    let validatedPhotos = null;
    if (booking.sub_service_code === "HOME_SERVICE") {
        validatedPhotos = validateVehiclePhotos(photos);
    }

    await pool.query(
        `UPDATE service_bookings
         SET partner_reached_at = COALESCE(partner_reached_at, CURRENT_TIMESTAMP),
             pickup_photos = COALESCE($1::jsonb, pickup_photos),
             updated_at = CURRENT_TIMESTAMP
         WHERE booking_id = $2`,
        [validatedPhotos ? JSON.stringify(validatedPhotos) : null, bookingId]
    );

    try {
        await sendFcmNotificationToUser({
            userId: booking.user_id,
            title: "Partner Reached Your Location 📍",
            body: `${booking.service_center_name} has reached your location for booking ${booking.booking_number}.`,
            data: {
                type: "PARTNER_REACHED_LOCATION",
                bookingId: String(bookingId),
                bookingNumber: booking.booking_number,
            },
        });
    } catch (notifErr) {
        console.error("[FCM Notification Error on Reach Location]:", notifErr);
    }

    return getPartnerBookingDetails({ serviceCenterId, bookingId });
};

/**
 * Submit 4 pickup photos (front, back, left, right) and mark vehicle picked up (PICK_N_DROP).
 */
export const submitVehiclePickup = async ({ serviceCenterId, bookingId, photos }) => {
    const check = await pool.query(
        `SELECT sb.booking_id, sb.booking_number, sb.booking_status, sb.user_id,
                sb.partner_reached_at, sb.vehicle_picked_at,
                sst.sub_service_code, sc.service_center_name
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!check.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = check.rows[0];
    if (booking.sub_service_code !== "PICK_N_DROP") {
        const error = new Error("Vehicle pickup is only applicable for Pick & Drop bookings");
        error.statusCode = 400;
        throw error;
    }
    if (["COMPLETED", "CANCELLED"].includes(booking.booking_status)) {
        const error = new Error(`Cannot pick up vehicle for a ${booking.booking_status.toLowerCase()} booking`);
        error.statusCode = 400;
        throw error;
    }
    if (!booking.partner_reached_at) {
        const error = new Error("Please reach the pickup location before marking vehicle as picked");
        error.statusCode = 400;
        throw error;
    }

    const validatedPhotos = validateVehiclePhotos(photos);

    await pool.query(
        `UPDATE service_bookings
         SET vehicle_picked_at = COALESCE(vehicle_picked_at, CURRENT_TIMESTAMP),
             pickup_photos = $1::jsonb,
             updated_at = CURRENT_TIMESTAMP
         WHERE booking_id = $2`,
        [JSON.stringify(validatedPhotos), bookingId]
    );

    try {
        await sendFcmNotificationToUser({
            userId: booking.user_id,
            title: "Vehicle Picked Up 🏍️",
            body: `Your vehicle (${booking.booking_number}) has been picked up by ${booking.service_center_name}.`,
            data: {
                type: "VEHICLE_PICKED_UP",
                bookingId: String(bookingId),
                bookingNumber: booking.booking_number,
            },
        });
    } catch (notifErr) {
        console.error("[FCM Notification Error on Vehicle Pickup]:", notifErr);
    }

    return getPartnerBookingDetails({ serviceCenterId, bookingId });
};

/**
 * Start service on a booking (marks IN_PROGRESS).
 */
export const startBookingService = async ({ serviceCenterId, bookingId }) => {
    const check = await pool.query(
        `SELECT sb.booking_id, sb.booking_number, sb.booking_status, sb.user_id,
                sb.partner_reached_at, sb.vehicle_picked_at,
                sst.sub_service_code, sc.service_center_name
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!check.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = check.rows[0];
    const currentStatus = booking.booking_status;
    if (currentStatus === "COMPLETED") {
        const error = new Error("Cannot start a service that has already been completed");
        error.statusCode = 400;
        throw error;
    }
    if (currentStatus === "CANCELLED") {
        const error = new Error("Cannot start a cancelled booking");
        error.statusCode = 400;
        throw error;
    }
    if (booking.sub_service_code === "HOME_SERVICE" && !booking.partner_reached_at) {
        const error = new Error("Please reach the customer location before starting the service");
        error.statusCode = 400;
        throw error;
    }
    if (booking.sub_service_code === "PICK_N_DROP" && (!booking.partner_reached_at || !booking.vehicle_picked_at)) {
        const error = new Error("Please reach pickup location and upload mandatory vehicle photos before starting the service");
        error.statusCode = 400;
        throw error;
    }

    await pool.query(
        `UPDATE service_bookings
         SET booking_status = 'IN_PROGRESS',
             service_started_at = COALESCE(service_started_at, CURRENT_TIMESTAMP),
             updated_at = CURRENT_TIMESTAMP
         WHERE booking_id = $1`,
        [bookingId]
    );

    try {
        await sendFcmNotificationToUser({
            userId: booking.user_id,
            title: "Service Started 🔧",
            body: `Your vehicle service (${booking.booking_number}) has started at ${booking.service_center_name}.`,
            data: {
                type: "SERVICE_STARTED",
                bookingId: String(bookingId),
                bookingNumber: booking.booking_number,
                bookingStatus: "IN_PROGRESS",
            },
        });
    } catch (notifErr) {
        console.error("[FCM Notification Error on Start Service]:", notifErr);
    }

    return getPartnerBookingDetails({ serviceCenterId, bookingId });
};

/**
 * Synchronizes booking financial settlement with the partner's wallet.
 * Partner Net Entitlement = (basePrice + deliveryCharge + extraAmount) - platformCommission.
 * If user paid cash to partner, partner has cash in hand:
 *   - Target wallet adjustment = Partner Net Entitlement - Cash Collected by partner.
 *   - If Target is positive => credit partner wallet.
 *   - If Target is negative => debit platform commission from partner wallet (can go negative).
 */
export const syncBookingWalletSettlement = async ({
    client,
    serviceCenterId,
    bookingId,
}) => {
    const bRes = await client.query(
        `SELECT booking_id, booking_number, service_center_id, base_price,
                delivery_charge, extra_amount, discount_amount, commission_amount,
                final_amount, paid_amount, due_amount, payment_status, payment_mode,
                booking_status
         FROM service_bookings
         WHERE booking_id = $1`,
        [bookingId]
    );
    if (!bRes.rowCount) return null;
    const b = bRes.rows[0];

    const basePrice = Number(b.base_price || 0);
    const deliveryCharge = Number(b.delivery_charge || 0);
    const extraAmount = Number(b.extra_amount || 0);
    const commissionAmount = Number(b.commission_amount || 0);
    const discountAmount = Number(b.discount_amount || 0);
    const paidAmount = Number(b.paid_amount || 0);
    const dueAmount = Number(b.due_amount || 0);
    const isFullyPaid = b.payment_status === "PAID" || dueAmount <= 0;

    // Service partner earned share is basePrice + deliveryCharge + extraAmount.
    // Platform commission is added on top of partner pricing for the customer.
    // Discounts / coupons are platform-sponsored promotions (waiving commission / subsidizing partner).
    const partnerTotalShare = Number((basePrice + deliveryCharge + extraAmount).toFixed(2));

    // Total cash collected directly by partner
    const cashRes = await client.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric AS total_cash
         FROM booking_payments
         WHERE booking_id = $1 AND gateway = 'CASH' AND status = 'PAID'`,
        [bookingId]
    );
    const cashCollected = Number(cashRes.rows[0].total_cash || 0);

    // Verified online payments
    const paidPaymentsRes = await client.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric AS total_paid
         FROM booking_payments
         WHERE booking_id = $1 AND status = 'PAID'`,
        [bookingId]
    );
    const totalVerifiedPaid = Number(paidPaymentsRes.rows[0]?.total_paid || 0);
    const actualTotalPaid = Math.max(paidAmount, totalVerifiedPaid, isFullyPaid ? Number(b.final_amount || 0) : 0);

    // Target net wallet: if fully paid, partner gets (partnerTotalShare - cashCollected).
    // If partial or unpaid, partner only receives wallet credit for online funds already paid.
    const targetNetWallet = isFullyPaid
        ? Number((partnerTotalShare - cashCollected).toFixed(2))
        : Number(Math.min(partnerTotalShare - cashCollected, Math.max(0, actualTotalPaid - cashCollected)).toFixed(2));

    // Total already credited / debited to partner's wallet for this booking
    const walletRes = await client.query(
        `SELECT
            COALESCE(SUM(CASE WHEN transaction_type = 'CREDIT' THEN amount ELSE 0 END), 0)::numeric AS total_credited,
            COALESCE(SUM(CASE WHEN transaction_type = 'DEBIT' AND tag = 'PLATFORM_COMMISSION' THEN amount ELSE 0 END), 0)::numeric AS total_commission_debited
         FROM partner_wallet_transactions
         WHERE booking_id = $1`,
        [bookingId]
    );
    const prevCredited = Number(walletRes.rows[0].total_credited || 0);
    const prevCommissionDebited = Number(walletRes.rows[0].total_commission_debited || 0);
    const prevNetWallet = Number((prevCredited - prevCommissionDebited).toFixed(2));

    const walletDelta = Number((targetNetWallet - prevNetWallet).toFixed(2));

    let tx = null;
    if (walletDelta > 0) {
        const desc = discountAmount > 0
            ? `Service earning for booking #${b.booking_number} (Partner share: ₹${partnerTotalShare.toFixed(2)}, Platform Commission: ₹${commissionAmount.toFixed(2)}, Coupon Subsidy: ₹${discountAmount.toFixed(2)}, Net Credited: ₹${walletDelta.toFixed(2)})`
            : `Service earning for booking #${b.booking_number} (Partner share: ₹${partnerTotalShare.toFixed(2)}, Platform Commission: ₹${commissionAmount.toFixed(2)}, Net Credited: ₹${walletDelta.toFixed(2)})`;

        tx = await creditPartnerWallet({
            serviceCenterId,
            bookingId,
            amount: walletDelta,
            tag: extraAmount > 0 ? "EXTRA_CHARGE_EARNING" : "SERVICE_EARNING",
            description: desc,
            client,
        });
    } else if (walletDelta < 0) {
        const debitAmount = Math.abs(walletDelta);
        const desc = `Platform commission deduction for cash booking #${b.booking_number} (Cash collected by partner: ₹${cashCollected.toFixed(2)}, Platform Commission: ₹${debitAmount.toFixed(2)})`;

        tx = await debitPartnerWallet({
            serviceCenterId,
            bookingId,
            amount: debitAmount,
            tag: "PLATFORM_COMMISSION",
            description: desc,
            allowNegative: true,
            client,
        });
    }

    return {
        partnerTotalShare,
        commissionAmount,
        discountAmount,
        cashCollected,
        walletDelta,
        transaction: tx,
    };
};

/**
 * Add or update extra amount on an IN_PROGRESS booking before completing the service.
 */
export const addBookingExtraAmount = async ({
    serviceCenterId,
    bookingId,
    extraAmount,
    extraAmountReason = null,
}) => {
    const check = await pool.query(
        `SELECT * FROM service_bookings WHERE service_center_id = $1 AND booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!check.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = check.rows[0];
    if (booking.booking_status === "COMPLETED") {
        const error = new Error("Cannot add extra amount to a completed booking");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status === "CANCELLED") {
        const error = new Error("Cannot add extra amount to a cancelled booking");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status !== "IN_PROGRESS") {
        const error = new Error("Service must be started before adding extra amount");
        error.statusCode = 400;
        throw error;
    }

    const numExtra = Math.max(0, Number(extraAmount) || 0);
    const basePrice = Number(booking.base_price || 0);
    const deliveryCharge = Number(booking.delivery_charge || 0);
    const discountAmount = Number(booking.discount_amount || 0);
    const commissionAmount = Number(booking.commission_amount || 0);

    const grossCustomerAmount = Number((basePrice + deliveryCharge + commissionAmount + numExtra).toFixed(2));
    const newTotalAmount = Math.max(0, Number((grossCustomerAmount - discountAmount).toFixed(2)));

    const paidPaymentsRes = await pool.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric AS total_paid
         FROM booking_payments
         WHERE booking_id = $1 AND status = 'PAID'`,
        [bookingId]
    );
    const totalPaidFromPayments = Number(paidPaymentsRes.rows[0]?.total_paid || 0);
    const alreadyPrepaid = booking.payment_status === "PAID" ? Number(booking.final_amount || 0) : 0;
    const paidAmount = Math.max(Number(booking.paid_amount || 0), totalPaidFromPayments, alreadyPrepaid);
    const newDueAmount = Math.max(0, Number((newTotalAmount - paidAmount).toFixed(2)));
    const newPaymentStatus = newDueAmount <= 0 ? "PAID" : (paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING");

    await pool.query(
        `UPDATE service_bookings
         SET extra_amount = $1,
             extra_amount_reason = $2,
             final_amount = $3,
             paid_amount = $4,
             due_amount = $5,
             payment_status = $6,
             updated_at = CURRENT_TIMESTAMP
         WHERE booking_id = $7`,
        [
            numExtra,
            extraAmountReason !== undefined && extraAmountReason !== null ? String(extraAmountReason).trim() : booking.extra_amount_reason,
            newTotalAmount,
            paidAmount,
            newDueAmount,
            newPaymentStatus,
            bookingId,
        ]
    );

    return getPartnerBookingDetails({ serviceCenterId, bookingId });
};

/**
 * Finish service on a booking (adds extra amount, recalculates totals, generates QR or settles cash, sends push notification).
 */
export const finishBookingService = async ({
    serviceCenterId,
    bookingId,
    extraAmount = undefined,
    extraAmountReason = undefined,
    paymentMode = null,
    isCashCollected = false,
    completedChecklist = [],
    photos = null,
}) => {
    const bookingCheck = await pool.query(
        `SELECT sb.*, sc.service_center_name, so.checklist, sst.sub_service_code
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_options so ON so.service_option_id = sb.service_option_id
         LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!bookingCheck.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = bookingCheck.rows[0];
    if (booking.booking_status === "COMPLETED") {
        const error = new Error("This booking has already been marked completed");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status === "CANCELLED") {
        const error = new Error("Cannot finish a cancelled booking");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status !== "IN_PROGRESS") {
        const error = new Error("Service must be started before it can be completed");
        error.statusCode = 400;
        throw error;
    }
    const isPickNDrop = booking.sub_service_code === "PICK_N_DROP";
    const isHomeService = booking.sub_service_code === "HOME_SERVICE";
    if (isPickNDrop && booking.service_work_completed_at) {
        const error = new Error("Service work is already completed. Please drop the vehicle at the customer location");
        error.statusCode = 400;
        throw error;
    }

    const expectedChecklist = Array.isArray(booking.checklist)
        ? booking.checklist.map((item) => String(item).trim()).filter(Boolean)
        : [];
    if (expectedChecklist.length > 0) {
        const providedItems = Array.isArray(completedChecklist)
            ? completedChecklist.map((item) => String(item).trim().toLowerCase()).filter(Boolean)
            : [];
        const providedSet = new Set(providedItems);
        const missingItems = expectedChecklist.filter((item) => !providedSet.has(item.toLowerCase()));
        if (missingItems.length > 0) {
            const error = new Error(
                `Please select all service checklist items before completing the service. Missing: ${missingItems.join(", ")}`
            );
            error.statusCode = 400;
            throw error;
        }
    }

    let completionPhotos = null;
    if (isHomeService) {
        completionPhotos = validateVehiclePhotos(photos);
    }

    const resolvedExtra = (extraAmount !== undefined && extraAmount !== null)
        ? Math.max(0, Number(extraAmount) || 0)
        : Math.max(0, Number(booking.extra_amount || 0));
    const resolvedExtraReason = (extraAmountReason !== undefined && extraAmountReason !== null)
        ? String(extraAmountReason).trim()
        : (booking.extra_amount_reason || null);
    const numExtra = resolvedExtra;
    const basePrice = Number(booking.base_price || 0);
    const deliveryCharge = Number(booking.delivery_charge || 0);
    const discountAmount = Number(booking.discount_amount || 0);
    const commissionAmount = Number(booking.commission_amount || 0);
    let paidAmount = Number(booking.paid_amount || 0);

    // Customer gross total before platform coupon discount
    const grossCustomerAmount = Number((basePrice + deliveryCharge + commissionAmount + numExtra).toFixed(2));
    // Customer final payable amount after coupon discount
    const newTotalAmount = Math.max(0, Number((grossCustomerAmount - discountAmount).toFixed(2)));
    // Service partner's full earned share (platform subsidizes coupon; commission added on top for customer)
    const partnerTotalShare = Number((basePrice + deliveryCharge + numExtra).toFixed(2));

    let finalPaymentStatus = booking.payment_status;
    let finalPaymentMode = booking.payment_mode;
    let finalBookingStatus = "IN_PROGRESS";

    const isCashMode = !isPickNDrop && (isCashCollected === true || String(paymentMode).toUpperCase() === "CASH");
    let qrCode = null;
    let walletSyncResult = null;

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        // Resolve actual paid amount from verified booking_payments or prepaid booking
        const paidPaymentsRes = await client.query(
            `SELECT COALESCE(SUM(amount), 0)::numeric AS total_paid
             FROM booking_payments
             WHERE booking_id = $1 AND status = 'PAID'`,
            [bookingId]
        );
        const totalPaidFromPayments = Number(paidPaymentsRes.rows[0]?.total_paid || 0);

        const alreadyPrepaid = (booking.payment_status === "PAID")
            ? Number(booking.final_amount || 0)
            : 0;

        paidAmount = Math.max(paidAmount, totalPaidFromPayments, alreadyPrepaid);
        let newDueAmount = Math.max(0, Number((newTotalAmount - paidAmount).toFixed(2)));

        if (isCashMode && newDueAmount > 0) {
            // Cash collected by partner at center
            const cashCollectedAmount = newDueAmount;
            paidAmount = Number((paidAmount + cashCollectedAmount).toFixed(2));
            newDueAmount = 0.00;
            finalPaymentStatus = "PAID";
            finalPaymentMode = (paidAmount - cashCollectedAmount) > 0 ? "SPLIT" : "CASH";

            const cashTxnId = `CASH_${booking.booking_number}_${Date.now()}`;
            // Record cash payment entry
            await client.query(
                `INSERT INTO booking_payments
                    (booking_id, user_id, gateway, amount, currency, status, payment_method, notes)
                 VALUES ($1, $2, 'CASH', $3, 'INR', 'PAID', 'CASH', $4)`,
                [
                    bookingId,
                    booking.user_id,
                    cashCollectedAmount,
                    JSON.stringify({
                        note: "Cash collected upon service completion",
                        paymentMode: "CASH",
                        paymentMethod: "CASH",
                        transactionReference: cashTxnId,
                        bookingNumber: booking.booking_number,
                        collectedAt: new Date().toISOString(),
                    }),
                ]
            );
        } else if (newDueAmount <= 0) {
            // User already paid full amount previously (e.g. at booking time)
            finalPaymentStatus = "PAID";
            finalPaymentMode = booking.payment_mode === "PAY_NOW" ? "ONLINE" : (booking.payment_mode || "ONLINE");
            finalBookingStatus = isPickNDrop ? "IN_PROGRESS" : "COMPLETED";
        } else {
            // Online mode or Pay Later: payment is still due -> keep IN_PROGRESS until paid
            finalPaymentStatus = paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING";
            finalPaymentMode = "ONLINE";
            finalBookingStatus = "IN_PROGRESS";
        }

        if (isCashMode && !isPickNDrop) {
            finalBookingStatus = "COMPLETED";
        }

        const workCompletedAt = new Date();
        const completedAt = finalBookingStatus === "COMPLETED" ? workCompletedAt : null;

        await client.query(
            `UPDATE service_bookings
             SET booking_status = $1,
                 extra_amount = $2,
                 extra_amount_reason = $3,
                 final_amount = $4,
                 paid_amount = $5,
                 due_amount = $6,
                 payment_status = $7,
                 payment_mode = $8,
                 service_work_completed_at = COALESCE(service_work_completed_at, $9),
                 service_completed_at = COALESCE(service_completed_at, $10),
                 completed_checklist = $11,
                 drop_photos = COALESCE($12::jsonb, drop_photos),
                 updated_at = CURRENT_TIMESTAMP
             WHERE booking_id = $13`,
            [
                finalBookingStatus,
                numExtra,
                resolvedExtraReason,
                newTotalAmount,
                paidAmount,
                newDueAmount,
                finalPaymentStatus,
                finalPaymentMode,
                workCompletedAt,
                completedAt,
                expectedChecklist,
                completionPhotos ? JSON.stringify(completionPhotos) : null,
                bookingId,
            ]
        );

        // Synchronize wallet settlement
        walletSyncResult = await syncBookingWalletSettlement({
            client,
            serviceCenterId,
            bookingId,
        });

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }

    // For WALK_IN / HOME_SERVICE: if pending due amount exists, generate dynamic UPI QR code
    // For PICK_N_DROP: QR & payment request are sent when partner drops the vehicle at customer's location
    const dueAmountForQr = Math.max(0, Number((newTotalAmount - paidAmount).toFixed(2)));
    if (!isPickNDrop && dueAmountForQr > 0) {
        try {
            qrCode = await createDynamicUpiQrCode({
                bookingId,
                bookingNumber: booking.booking_number,
                amount: dueAmountForQr,
                serviceCenterId,
            });
            if (qrCode?.qrCodeId) {
                await pool.query(
                    `UPDATE service_bookings SET razorpay_qr_code_id = $1 WHERE booking_id = $2`,
                    [qrCode.qrCodeId, bookingId]
                );
            }
        } catch (qrErr) {
            console.error("[Razorpay QR] Error creating dynamic QR code:", qrErr.message);
        }
    }

    // Dispatch FCM Push Notification to Customer
    let notificationResult = null;
    const finalRemainingDue = Math.max(0, Number((newTotalAmount - paidAmount).toFixed(2)));
    try {
        const title = isPickNDrop
            ? "Service Work Done — Out for Drop 🚚"
            : (finalPaymentStatus === "PAID"
                ? "Service Completed 🏁"
                : `Service Ready - Payment Due: ₹${finalRemainingDue.toFixed(2)}`);

        const reasonNote = resolvedExtraReason ? ` (${resolvedExtraReason})` : "";
        const body = isPickNDrop
            ? `Service work on your vehicle (${booking.booking_number}) is complete at ${booking.service_center_name}. Partner is heading to drop your vehicle.${finalRemainingDue > 0 ? ` Total due on drop: ₹${finalRemainingDue.toFixed(2)}.` : ""}`
            : (finalPaymentStatus === "PAID"
                ? (numExtra > 0
                    ? `Your vehicle service (${booking.booking_number}) has been completed by ${booking.service_center_name}. Total amount ₹${newTotalAmount.toFixed(2)} paid in full.`
                    : `Your vehicle service (${booking.booking_number}) has been completed by ${booking.service_center_name}. Thank you!`)
                : `Your vehicle service (${booking.booking_number}) has been finished! Extra amount ₹${numExtra.toFixed(2)}${reasonNote} was added. Remaining due: ₹${finalRemainingDue.toFixed(2)}. Please tap Pay Now to complete payment or scan QR at center.`);

        notificationResult = await sendFcmNotificationToUser({
            userId: booking.user_id,
            title,
            body,
            data: {
                type: isPickNDrop ? "READY_FOR_DROP" : (finalPaymentStatus === "PAID" ? "SERVICE_COMPLETED" : "PAYMENT_REQUEST"),
                bookingId: String(bookingId),
                bookingNumber: booking.booking_number,
                bookingStatus: finalBookingStatus,
                extraAmount: numExtra.toFixed(2),
                totalAmount: newTotalAmount.toFixed(2),
                paidAmount: paidAmount.toFixed(2),
                dueAmount: finalRemainingDue.toFixed(2),
                paymentStatus: finalPaymentStatus,
                canPay: !isPickNDrop && finalRemainingDue > 0 ? "true" : "false",
                qrCodeUrl: qrCode?.imageUrl || "",
                upiUrl: qrCode?.upiUrl || "",
            },
        });
    } catch (notifErr) {
        console.error("FCM dispatch error:", notifErr);
    }

    const updatedBooking = await getPartnerBookingDetails({ serviceCenterId, bookingId });
    return {
        booking: updatedBooking,
        qrCode,
        financialBreakdown: {
            basePrice,
            deliveryCharge,
            extraAmount: numExtra,
            grossServicePrice: grossCustomerAmount,
            discountSponsoredByMyYaan: discountAmount,
            customerTotalPayable: newTotalAmount,
            customerPaidAmount: paidAmount,
            remainingDueToPay: finalRemainingDue,
            platformCommission: commissionAmount,
            partnerTotalShare,
            walletSettlement: walletSyncResult,
        },
        notification: notificationResult,
    };
};

/**
 * Submit 4 drop photos (front, back, left, right) at customer's location and select payment mode (CASH or ONLINE)
 * to drop the vehicle (PICK_N_DROP). Completes the booking immediately if paid/cash, or sends payment notification/QR if online.
 */
export const submitVehicleDrop = async ({
    serviceCenterId,
    bookingId,
    photos,
    paymentMode = null,
    isCashCollected = false,
}) => {
    const bookingCheck = await pool.query(
        `SELECT sb.*, sc.service_center_name, sst.sub_service_code
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!bookingCheck.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = bookingCheck.rows[0];
    if (booking.sub_service_code !== "PICK_N_DROP") {
        const error = new Error("Vehicle drop is only applicable for Pick & Drop bookings");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status === "COMPLETED") {
        const error = new Error("This booking has already been marked completed");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status === "CANCELLED") {
        const error = new Error("Cannot drop vehicle for a cancelled booking");
        error.statusCode = 400;
        throw error;
    }
    if (booking.booking_status !== "IN_PROGRESS" || !booking.service_work_completed_at) {
        const error = new Error("Please start and finish the service work before dropping the vehicle");
        error.statusCode = 400;
        throw error;
    }

    const validatedPhotos = validateVehiclePhotos(photos);

    const normalizedMode = paymentMode ? String(paymentMode).toUpperCase() : null;
    const isCashMode = isCashCollected === true || normalizedMode === "CASH";
    const isOnlineMode = normalizedMode === "ONLINE";

    let paidAmount = Number(booking.paid_amount || 0);
    const totalAmount = Number(booking.final_amount || 0);
    let qrCode = null;
    let walletSyncResult = null;
    let finalBookingStatus = "IN_PROGRESS";
    let finalPaymentStatus = booking.payment_status;
    let finalPaymentMode = booking.payment_mode;
    let newDueAmount = 0;

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const paidPaymentsRes = await client.query(
            `SELECT COALESCE(SUM(amount), 0)::numeric AS total_paid
             FROM booking_payments
             WHERE booking_id = $1 AND status = 'PAID'`,
            [bookingId]
        );
        const totalPaidFromPayments = Number(paidPaymentsRes.rows[0]?.total_paid || 0);
        const alreadyPrepaid = booking.payment_status === "PAID" ? totalAmount : 0;
        paidAmount = Math.max(paidAmount, totalPaidFromPayments, alreadyPrepaid);
        newDueAmount = Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));

        if (newDueAmount > 0 && !isCashMode && !isOnlineMode) {
            const error = new Error("Please select payment mode (CASH or ONLINE) to drop the vehicle");
            error.statusCode = 400;
            throw error;
        }

        if (newDueAmount > 0 && isCashMode) {
            const cashCollectedAmount = newDueAmount;
            paidAmount = Number((paidAmount + cashCollectedAmount).toFixed(2));
            newDueAmount = 0.00;
            finalPaymentStatus = "PAID";
            finalPaymentMode = (paidAmount - cashCollectedAmount) > 0 ? "SPLIT" : "CASH";
            finalBookingStatus = "COMPLETED";

            const cashTxnId = `CASH_${booking.booking_number}_${Date.now()}`;
            await client.query(
                `INSERT INTO booking_payments
                    (booking_id, user_id, gateway, amount, currency, status, payment_method, notes)
                 VALUES ($1, $2, 'CASH', $3, 'INR', 'PAID', 'CASH', $4)`,
                [
                    bookingId,
                    booking.user_id,
                    cashCollectedAmount,
                    JSON.stringify({
                        note: "Cash collected upon vehicle drop",
                        paymentMode: "CASH",
                        paymentMethod: "CASH",
                        transactionReference: cashTxnId,
                        bookingNumber: booking.booking_number,
                        collectedAt: new Date().toISOString(),
                    }),
                ]
            );
        } else if (newDueAmount <= 0) {
            finalPaymentStatus = "PAID";
            finalPaymentMode = booking.payment_mode === "PAY_NOW" ? "ONLINE" : (booking.payment_mode || "ONLINE");
            finalBookingStatus = "COMPLETED";
        } else {
            // ONLINE selected with due > 0: vehicle dropped, waiting for customer online payment
            finalPaymentStatus = paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING";
            finalPaymentMode = "ONLINE";
            finalBookingStatus = "IN_PROGRESS";
        }

        const droppedAt = new Date();
        const completedAt = finalBookingStatus === "COMPLETED" ? droppedAt : null;

        await client.query(
            `UPDATE service_bookings
             SET booking_status = $1,
                 paid_amount = $2,
                 due_amount = $3,
                 payment_status = $4,
                 payment_mode = $5,
                 vehicle_dropped_at = COALESCE(vehicle_dropped_at, $6),
                 drop_photos = $7::jsonb,
                 service_completed_at = COALESCE(service_completed_at, $8),
                 updated_at = CURRENT_TIMESTAMP
             WHERE booking_id = $9`,
            [
                finalBookingStatus,
                paidAmount,
                newDueAmount,
                finalPaymentStatus,
                finalPaymentMode,
                droppedAt,
                JSON.stringify(validatedPhotos),
                completedAt,
                bookingId,
            ]
        );

        walletSyncResult = await syncBookingWalletSettlement({
            client,
            serviceCenterId,
            bookingId,
        });

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }

    if (newDueAmount > 0 && isOnlineMode) {
        try {
            qrCode = await createDynamicUpiQrCode({
                bookingId,
                bookingNumber: booking.booking_number,
                amount: newDueAmount,
                serviceCenterId,
            });
            if (qrCode?.qrCodeId) {
                await pool.query(
                    `UPDATE service_bookings SET razorpay_qr_code_id = $1 WHERE booking_id = $2`,
                    [qrCode.qrCodeId, bookingId]
                );
            }
        } catch (qrErr) {
            console.error("[Razorpay QR] Error creating dynamic QR code on drop:", qrErr.message);
        }
    }

    let notificationResult = null;
    try {
        const title = finalBookingStatus === "COMPLETED"
            ? "Vehicle Dropped & Service Completed 🏁"
            : `Vehicle Dropped - Payment Due: ₹${newDueAmount.toFixed(2)}`;
        const body = finalBookingStatus === "COMPLETED"
            ? `Your vehicle (${booking.booking_number}) has been dropped by ${booking.service_center_name}. Total amount ₹${totalAmount.toFixed(2)} paid in full. Thank you!`
            : `Your vehicle (${booking.booking_number}) has been dropped by ${booking.service_center_name}. Please pay ₹${newDueAmount.toFixed(2)} online or scan QR to complete your service.`;

        notificationResult = await sendFcmNotificationToUser({
            userId: booking.user_id,
            title,
            body,
            data: {
                type: finalBookingStatus === "COMPLETED" ? "SERVICE_COMPLETED" : "PAYMENT_REQUEST",
                bookingId: String(bookingId),
                bookingNumber: booking.booking_number,
                bookingStatus: finalBookingStatus,
                totalAmount: totalAmount.toFixed(2),
                paidAmount: paidAmount.toFixed(2),
                dueAmount: newDueAmount.toFixed(2),
                paymentStatus: finalPaymentStatus,
                canPay: newDueAmount > 0 ? "true" : "false",
                qrCodeUrl: qrCode?.imageUrl || "",
                upiUrl: qrCode?.upiUrl || "",
            },
        });
    } catch (notifErr) {
        console.error("[FCM Notification Error on Drop]:", notifErr);
    }

    const updatedBooking = await getPartnerBookingDetails({ serviceCenterId, bookingId });
    return {
        booking: updatedBooking,
        qrCode,
        walletSettlement: walletSyncResult,
        notification: notificationResult,
    };
};

/**
 * Record a payment on a booking (CASH collected or ONLINE payment via QR/gateway).
 * Automatically marks service COMPLETED when due amount reaches 0, credits/settles wallet,
 * and sends real-time push notifications to both Partner and Customer.
 */
export const recordBookingPayment = async ({
    serviceCenterId,
    bookingId,
    amount,
    paymentMode = "CASH",
    paymentMethod = null,
    transactionReference = null,
}) => {
    const bookingCheck = await pool.query(
        `SELECT sb.*, sc.service_center_name, sst.sub_service_code
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_sub_types sst ON sst.sub_service_id = sb.sub_service_id
         WHERE sb.service_center_id = $1 AND sb.booking_id = $2`,
        [serviceCenterId, bookingId]
    );

    if (!bookingCheck.rowCount) {
        const error = new Error("Booking not found for this service centre");
        error.statusCode = 404;
        throw error;
    }

    const booking = bookingCheck.rows[0];
    if (booking.booking_status === "CANCELLED") {
        const error = new Error("Cannot record payment for a cancelled booking");
        error.statusCode = 400;
        throw error;
    }
    if (!["IN_PROGRESS", "COMPLETED"].includes(booking.booking_status)) {
        const error = new Error("Service must be started before recording payment");
        error.statusCode = 400;
        throw error;
    }
    if (booking.sub_service_code === "PICK_N_DROP" && !booking.vehicle_dropped_at) {
        const error = new Error("Please drop the vehicle with mandatory photos before recording final payment");
        error.statusCode = 400;
        throw error;
    }

    const payAmount = Number(amount);
    if (!payAmount || payAmount <= 0) {
        const error = new Error("Payment amount must be greater than zero");
        error.statusCode = 400;
        throw error;
    }

    let currentDue = Number(booking.due_amount || 0);
    if (currentDue <= 0 && booking.payment_status !== "PAID") {
        currentDue = Math.max(0, Number(booking.final_amount || 0) - Number(booking.paid_amount || 0));
    }
    if (payAmount > currentDue) {
        const error = new Error(`Payment amount (₹${payAmount}) cannot exceed the due amount (₹${currentDue})`);
        error.statusCode = 400;
        throw error;
    }

    const mode = String(paymentMode).toUpperCase() === "ONLINE" ? "ONLINE" : "CASH";
    const isOnline = mode === "ONLINE";
    const prevPaid = Number(booking.paid_amount || 0);
    const newPaidAmount = Number((prevPaid + payAmount).toFixed(2));
    const newDueAmount = Math.max(0, Number((currentDue - payAmount).toFixed(2)));

    // Clean uppercase payment method: UPI, CARD, NETBANKING, WALLET, CASH
    let normalizedMethod = isOnline ? "UPI" : "CASH";
    if (paymentMethod) {
        const m = String(paymentMethod).toUpperCase();
        if (m.includes("CARD") || m.includes("DEBIT") || m.includes("CREDIT")) normalizedMethod = "CARD";
        else if (m.includes("UPI")) normalizedMethod = "UPI";
        else if (m.includes("NETBANKING") || m.includes("NB")) normalizedMethod = "NETBANKING";
        else if (m.includes("WALLET")) normalizedMethod = "WALLET";
        else if (m.includes("CASH")) normalizedMethod = "CASH";
        else normalizedMethod = m;
    }

    const rzpPaymentId = (isOnline && transactionReference && String(transactionReference).startsWith("pay_"))
        ? String(transactionReference).trim()
        : null;

    let paymentStatus = booking.payment_status;
    let bookingStatus = booking.booking_status;
    let finalPaymentMode = booking.payment_mode;

    if (newDueAmount === 0) {
        paymentStatus = "PAID";
        bookingStatus = "COMPLETED"; // When customer finishes payment, service is completed!
        if (booking.payment_mode && booking.payment_mode !== mode) {
            finalPaymentMode = "SPLIT";
        } else {
            finalPaymentMode = mode;
        }
    } else {
        paymentStatus = "PARTIALLY_PAID";
    }

    let walletSyncResult = null;
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        // Record in booking_payments
        await client.query(
            `INSERT INTO booking_payments
                (booking_id, user_id, gateway, razorpay_payment_id, amount, currency, status, payment_method, notes)
             VALUES ($1, $2, $3, $4, $5, 'INR', 'PAID', $6, $7)`,
            [
                bookingId,
                booking.user_id,
                isOnline ? "RAZORPAY" : "CASH",
                rzpPaymentId,
                payAmount,
                normalizedMethod,
                JSON.stringify({
                    transactionReference,
                    paymentMode: mode,
                    paymentMethod: normalizedMethod,
                    bookingNumber: booking.booking_number,
                    paidAt: new Date().toISOString(),
                }),
            ]
        );

        const completedAt = bookingStatus === "COMPLETED" ? new Date() : null;

        // Update service_bookings
        await client.query(
            `UPDATE service_bookings
             SET paid_amount = $1,
                 due_amount = $2,
                 payment_status = $3,
                 booking_status = $4,
                 payment_mode = $5,
                 service_completed_at = COALESCE(service_completed_at, $6),
                 updated_at = CURRENT_TIMESTAMP
             WHERE booking_id = $7`,
            [newPaidAmount, newDueAmount, paymentStatus, bookingStatus, finalPaymentMode, completedAt, bookingId]
        );

        // Synchronize wallet ledger
        walletSyncResult = await syncBookingWalletSettlement({
            client,
            serviceCenterId,
            bookingId,
        });

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }

    // When payment completes full due amount, dispatch real-time notifications to Partner and Customer
    if (newDueAmount === 0) {
        const txnLabel = transactionReference ? ` (Txn: ${transactionReference})` : "";
        try {
            await sendFcmNotificationToPartner({
                serviceCenterId,
                title: "Payment Received - Service Completed! 🏁",
                body: `₹${payAmount.toFixed(2)} received via ${mode} (${normalizedMethod})${txnLabel} for booking #${booking.booking_number}. Service is now marked COMPLETED.`,
                data: {
                    type: "SERVICE_COMPLETED",
                    bookingId: String(bookingId),
                    bookingNumber: booking.booking_number,
                    paymentStatus: "PAID",
                    bookingStatus: "COMPLETED",
                    paymentMode: finalPaymentMode,
                    paymentMethod: normalizedMethod,
                    paymentTxnId: transactionReference || "",
                    paidAmount: newPaidAmount.toFixed(2),
                    dueAmount: "0.00",
                },
            });
        } catch (notifErr) {
            console.error("[FCM Partner Notification Error]:", notifErr);
        }

        try {
            await sendFcmNotificationToUser({
                userId: booking.user_id,
                title: "Payment Successful - Service Completed! 🏁",
                body: `Payment of ₹${payAmount.toFixed(2)} received for booking #${booking.booking_number}. Your vehicle service has been completed by ${booking.service_center_name}. Thank you!`,
                data: {
                    type: "SERVICE_COMPLETED",
                    bookingId: String(bookingId),
                    bookingNumber: booking.booking_number,
                    paymentStatus: "PAID",
                    bookingStatus: "COMPLETED",
                    paidAmount: newPaidAmount.toFixed(2),
                    dueAmount: "0.00",
                },
            });
        } catch (notifErr) {
            console.error("[FCM Customer Notification Error]:", notifErr);
        }
    }

    const updatedBooking = await getPartnerBookingDetails({ serviceCenterId, bookingId });
    return {
        ...updatedBooking,
        booking: updatedBooking,
        walletSettlement: walletSyncResult,
    };
};

/**
 * Checks the real-time payment status of a booking (used by partner app when displaying QR code).
 */
export const getBookingQrPaymentStatus = async ({ serviceCenterId, bookingId }) => {
    const qrRow = await pool.query(
        `SELECT razorpay_qr_code_id, due_amount, payment_status
         FROM service_bookings
         WHERE service_center_id = $1 AND booking_id = $2`,
        [serviceCenterId, bookingId]
    );
    if (!qrRow.rowCount) {
        const error = new Error("Booking not found");
        error.statusCode = 404;
        throw error;
    }

    const { razorpay_qr_code_id: qrCodeId, due_amount: rawDue, payment_status: rawPayStatus } = qrRow.rows[0];
    if (qrCodeId && !String(qrCodeId).startsWith("qr_sim_") && rawPayStatus !== "PAID" && Number(rawDue || 0) > 0) {
        const qrPayments = await fetchRazorpayQrCodePayments(qrCodeId);
        const captured = qrPayments.find((p) => p.status === "captured");
        if (captured) {
            const paidRupees = Number(((captured.amount || 0) / 100).toFixed(2));
            if (paidRupees > 0) {
                await recordBookingPayment({
                    serviceCenterId,
                    bookingId,
                    amount: Math.min(paidRupees, Number(rawDue)),
                    paymentMode: "ONLINE",
                    paymentMethod: String(captured.method || "UPI").toUpperCase(),
                    transactionReference: captured.id,
                });
            }
        }
    }

    const booking = await getPartnerBookingDetails({ serviceCenterId, bookingId });
    if (!booking) {
        const error = new Error("Booking not found");
        error.statusCode = 404;
        throw error;
    }

    const dueAmount = Number(booking.pricing?.dueAmount || 0);
    const isPaid = dueAmount === 0 ||
                   booking.paymentStatus === "PAID" ||
                   booking.paymentStatus === "CASH_COLLECTED";

    return {
        bookingId,
        bookingNumber: booking.bookingNumber,
        isPaid,
        serviceStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        paymentMode: booking.paymentMode,
        paidAmount: Number(booking.pricing?.paidAmount || 0),
        dueAmount,
        finalAmount: Number(booking.pricing?.finalAmount || 0),
        message: isPaid ? "Payment received. Service is completed!" : "Waiting for customer payment...",
    };
};
