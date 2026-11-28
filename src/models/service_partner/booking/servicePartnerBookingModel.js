import pool from "../../../config/db.js";
import { sendFcmNotificationToUser, sendFcmNotificationToPartner } from "../../../utils/fcmNotification.js";
import { creditPartnerWallet, debitPartnerWallet } from "../wallet/servicePartnerWalletModel.js";
import { createDynamicUpiQrCode } from "../../../utils/razorpay.js";

const BOOKING_SELECT_SQL = `
    SELECT sb.booking_id, sb.booking_number, sb.booking_date, sb.booking_time_slot,
           sb.slot_start_time, sb.slot_end_time,
           sb.booking_status, sb.payment_status, sb.payment_mode,
           sb.base_price, sb.delivery_charge, sb.discount_amount, sb.commission_amount,
           sb.extra_amount, sb.extra_amount_reason, sb.final_amount,
           sb.paid_amount, sb.due_amount,
           sb.service_started_at, sb.service_completed_at, sb.completed_checklist, sb.created_at,
           u.user_id AS customer_user_id, u.mobile AS customer_mobile,
           up.first_name, up.last_name, up.profile_pic_url,
           COALESCE(up.profile_pic_media_code, up.profile_pic_id::text) AS profile_pic_id,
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
           so.short_description, so.full_description, so.checklist,
           so.additional_charge_note, so.estimated_duration_minutes, so.warranty_description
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
`;

export const formatBookingRow = (row) => {
    const checklist = Array.isArray(row.checklist) ? row.checklist : [];
    const completedChecklist = Array.isArray(row.completed_checklist) ? row.completed_checklist : [];
    const dueAmount = row.payment_status === "PAID"
        ? 0
        : Number(row.due_amount !== null && row.due_amount !== undefined ? row.due_amount : row.final_amount);
    const isStartedOrCompleted = ["IN_PROGRESS", "COMPLETED"].includes(row.booking_status);

    return {
        bookingId: Number(row.booking_id),
        bookingNumber: row.booking_number,
        bookingDate: row.booking_date instanceof Date ? row.booking_date.toISOString().split("T")[0] : String(row.booking_date).split("T")[0],
        bookingTimeSlot: row.booking_time_slot,
        slotStartTime: row.slot_start_time,
        slotEndTime: row.slot_end_time,
        bookingStatus: row.booking_status,
        paymentStatus: row.payment_status,
        paymentMode: row.payment_mode,
        actions: {
            canStartService: ["PENDING", "CONFIRMED"].includes(row.booking_status),
            canCompleteService: row.booking_status === "IN_PROGRESS",
            canRecordPayment: isStartedOrCompleted && dueAmount > 0,
            canRecordCashPayment: isStartedOrCompleted && dueAmount > 0,
            requiresChecklistCompletion: checklist.length > 0,
        },
        customer: {
            userId: Number(row.customer_user_id),
            name: [row.first_name, row.last_name].filter(Boolean).join(" ").trim() || "Customer",
            mobile: row.customer_mobile,
            profilePicId: row.profile_pic_id || null,
            profilePicUrl: row.profile_pic_url || null,
        },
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
            checklist,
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
                shortDescription: row.short_description || null,
                fullDescription: row.full_description || null,
                checklist,
                additionalChargeNote: row.additional_charge_note || null,
                estimatedDurationMinutes: row.estimated_duration_minutes ? Number(row.estimated_duration_minutes) : null,
                warrantyDescription: row.warranty_description || null,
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
        timing: {
            serviceStartedAt: row.service_started_at || null,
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
 * Start service on a booking (marks IN_PROGRESS).
 */
export const startBookingService = async ({ serviceCenterId, bookingId }) => {
    const check = await pool.query(
        `SELECT sb.booking_id, sb.booking_number, sb.booking_status, sb.user_id, sc.service_center_name
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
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
 * Finish service on a booking (adds extra amount, recalculates totals, generates QR or settles cash, sends push notification).
 */
export const finishBookingService = async ({
    serviceCenterId,
    bookingId,
    extraAmount = 0,
    extraAmountReason = null,
    paymentMode = null,
    isCashCollected = false,
    completedChecklist = [],
}) => {
    const bookingCheck = await pool.query(
        `SELECT sb.*, sc.service_center_name, so.checklist
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
         LEFT JOIN service_options so ON so.service_option_id = sb.service_option_id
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

    const numExtra = Math.max(0, Number(extraAmount) || 0);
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
    // When service partner clicks finish, the physical service work is completed
    const finalBookingStatus = "COMPLETED";

    const isCashMode = isCashCollected === true || String(paymentMode).toUpperCase() === "CASH";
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
        } else {
            // Online mode: physical service complete, payment due online from customer
            finalPaymentStatus = paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING";
            finalPaymentMode = "ONLINE";
        }

        const completedAt = new Date();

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
                 service_completed_at = COALESCE(service_completed_at, $9),
                 completed_checklist = $10,
                 updated_at = CURRENT_TIMESTAMP
             WHERE booking_id = $11`,
            [
                finalBookingStatus,
                numExtra,
                extraAmountReason ? String(extraAmountReason).trim() : null,
                newTotalAmount,
                paidAmount,
                newDueAmount,
                finalPaymentStatus,
                finalPaymentMode,
                completedAt,
                expectedChecklist,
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

    // If pending due amount exists, generate dynamic UPI QR code for immediate scanning
    const dueAmountForQr = Math.max(0, Number((newTotalAmount - paidAmount).toFixed(2)));
    if (dueAmountForQr > 0) {
        try {
            qrCode = await createDynamicUpiQrCode({
                bookingId,
                bookingNumber: booking.booking_number,
                amount: dueAmountForQr,
                serviceCenterId,
            });
        } catch (qrErr) {
            console.error("[Razorpay QR] Error creating dynamic QR code:", qrErr.message);
        }
    }

    // Dispatch FCM Push Notification to Customer
    let notificationResult = null;
    const finalRemainingDue = Math.max(0, Number((newTotalAmount - paidAmount).toFixed(2)));
    try {
        const title = finalPaymentStatus === "PAID"
            ? "Service Completed 🏁"
            : `Service Ready - Payment Due: ₹${finalRemainingDue.toFixed(2)}`;

        const reasonNote = extraAmountReason ? ` (${extraAmountReason})` : "";
        const body = finalPaymentStatus === "PAID"
            ? (numExtra > 0
                ? `Your vehicle service (${booking.booking_number}) has been completed by ${booking.service_center_name}. Total amount ₹${newTotalAmount.toFixed(2)} paid in full.`
                : `Your vehicle service (${booking.booking_number}) has been completed by ${booking.service_center_name}. Thank you!`)
            : `Your vehicle service (${booking.booking_number}) has been finished! Extra amount ₹${numExtra.toFixed(2)}${reasonNote} was added. Remaining due: ₹${finalRemainingDue.toFixed(2)}. Please tap Pay Now to complete payment or scan QR at center.`;

        notificationResult = await sendFcmNotificationToUser({
            userId: booking.user_id,
            title,
            body,
            data: {
                type: finalPaymentStatus === "PAID" ? "SERVICE_COMPLETED" : "PAYMENT_REQUEST",
                bookingId: String(bookingId),
                bookingNumber: booking.booking_number,
                bookingStatus: finalBookingStatus,
                extraAmount: numExtra.toFixed(2),
                totalAmount: newTotalAmount.toFixed(2),
                paidAmount: paidAmount.toFixed(2),
                dueAmount: finalRemainingDue.toFixed(2),
                paymentStatus: finalPaymentStatus,
                canPay: finalRemainingDue > 0 ? "true" : "false",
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
        `SELECT sb.*, sc.service_center_name
         FROM service_bookings sb
         JOIN service_centers sc ON sc.service_center_id = sb.service_center_id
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
