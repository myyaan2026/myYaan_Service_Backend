import pool from "../../../config/db.js";
import { getMyServiceCenter } from "../servicePartnerModel.js";

export const DAYS_OF_WEEK = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
];

export const DEFAULT_WALK_IN_CAPACITY = 5;
export const DEFAULT_PICK_N_DROP_CAPACITY = 2;
export const DEFAULT_HOME_SERVICE_CAPACITY = 2;
export const SLOT_DURATION_HOURS = 2;

const pad = (n) => String(n).padStart(2, "0");

export const timeToMinutes = (timeStr) => {
    if (!timeStr) return null;
    const clean = String(timeStr).trim();
    const parts = clean.split(":");
    if (parts.length < 2) return null;
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
};

export const minutesToTime = (min) => {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${pad(h)}:${pad(m)}`;
};

export const formatDbTime = (timeStr) => {
    if (!timeStr) return null;
    const clean = String(timeStr).trim();
    return clean.slice(0, 5);
};

export const generate2HourSlots = ({
    isOpen24x7 = false,
    openingTime = "09:00",
    closingTime = "21:00",
    defaultWalkInCapacity = DEFAULT_WALK_IN_CAPACITY,
    defaultPickNDropCapacity = DEFAULT_PICK_N_DROP_CAPACITY,
    defaultHomeServiceCapacity = DEFAULT_HOME_SERVICE_CAPACITY,
    overrides = [],
}) => {
    const overrideMap = new Map();
    for (const ov of overrides || []) {
        const start = formatDbTime(ov.startTime || ov.start_time);
        const end = formatDbTime(ov.endTime || ov.end_time);
        if (start && end) {
            overrideMap.set(`${start}-${end}`, ov);
        }
    }

    const startTotalMin = isOpen24x7 ? 0 : timeToMinutes(openingTime);
    const endTotalMin = isOpen24x7 ? 24 * 60 : timeToMinutes(closingTime);

    if (startTotalMin === null || endTotalMin === null || endTotalMin <= startTotalMin) {
        return [];
    }

    const slotDurationMin = SLOT_DURATION_HOURS * 60;
    const slots = [];

    for (let current = startTotalMin; current + slotDurationMin <= endTotalMin; current += slotDurationMin) {
        const slotStart = minutesToTime(current);
        const slotEnd = minutesToTime(current + slotDurationMin);
        const key = `${slotStart}-${slotEnd}`;
        const override = overrideMap.get(key);

        const walkIn = override?.walkInCapacity ?? override?.walk_in_capacity;
        const pickNDrop = override?.pickNDropCapacity ?? override?.pick_n_drop_capacity;
        const homeService = override?.homeServiceCapacity ?? override?.home_service_capacity;
        const available = override?.isAvailable ?? override?.is_available;

        const walkInCapacity = walkIn !== undefined && walkIn !== null ? Number(walkIn) : defaultWalkInCapacity;
        const pickNDropCapacity = pickNDrop !== undefined && pickNDrop !== null ? Number(pickNDrop) : defaultPickNDropCapacity;
        const homeServiceCapacity = homeService !== undefined && homeService !== null ? Number(homeService) : defaultHomeServiceCapacity;
        const isAvailable = available !== undefined && available !== null ? Boolean(available) : true;

        slots.push({
            slotId: key,
            startTime: slotStart,
            endTime: slotEnd,
            walkInCapacity,
            pickNDropCapacity,
            homeServiceCapacity,
            totalCapacity: walkInCapacity + pickNDropCapacity + homeServiceCapacity,
            isAvailable,
            isCustomized: Boolean(override),
        });
    }

    return slots;
};

export const getServiceCenterTimingSlots = async ({ userId, serviceCenterId = null }) => {
    let resolvedCenterId = serviceCenterId;
    if (!resolvedCenterId) {
        const center = await getMyServiceCenter(userId);
        if (!center) return null;
        resolvedCenterId = center.serviceCenterId;
    } else {
        const centerCheck = await pool.query(
            "SELECT service_center_id FROM service_centers WHERE service_center_id=$1 AND user_id=$2 AND is_active=TRUE",
            [resolvedCenterId, userId]
        );
        if (!centerCheck.rowCount) return null;
    }

    const timingQuery = await pool.query(
        `SELECT is_open_24x7 AS "isOpen24x7",
                opening_time::text AS "openingTime",
                closing_time::text AS "closingTime",
                open_days AS "openDays",
                slot_duration_hours AS "slotDurationHours",
                default_walk_in_capacity AS "defaultWalkInCapacity",
                default_pick_n_drop_capacity AS "defaultPickNDropCapacity",
                default_home_service_capacity AS "defaultHomeServiceCapacity",
                created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM service_center_timing_slots
         WHERE service_center_id=$1`,
        [resolvedCenterId]
    );

    const overridesQuery = await pool.query(
        `SELECT start_time::text AS "startTime",
                end_time::text AS "endTime",
                walk_in_capacity AS "walkInCapacity",
                pick_n_drop_capacity AS "pickNDropCapacity",
                home_service_capacity AS "homeServiceCapacity",
                is_available AS "isAvailable"
         FROM service_center_slot_overrides
         WHERE service_center_id=$1
         ORDER BY start_time`,
        [resolvedCenterId]
    );

    const overrides = (overridesQuery.rows || []).map((row) => ({
        startTime: formatDbTime(row.startTime),
        endTime: formatDbTime(row.endTime),
        walkInCapacity: row.walkInCapacity,
        pickNDropCapacity: row.pickNDropCapacity,
        homeServiceCapacity: row.homeServiceCapacity,
        isAvailable: row.isAvailable,
    }));

    if (!timingQuery.rowCount) {
        // Return sensible default timing and slots if not configured yet
        const defaultSlots = generate2HourSlots({
            isOpen24x7: false,
            openingTime: "09:00",
            closingTime: "21:00",
            defaultWalkInCapacity: DEFAULT_WALK_IN_CAPACITY,
            defaultPickNDropCapacity: DEFAULT_PICK_N_DROP_CAPACITY,
            defaultHomeServiceCapacity: DEFAULT_HOME_SERVICE_CAPACITY,
            overrides: [],
        });

        return {
            serviceCenterId: resolvedCenterId,
            isConfigured: false,
            isOpen24x7: false,
            openingTime: "09:00",
            closingTime: "21:00",
            openDays: DAYS_OF_WEEK,
            slotDurationHours: SLOT_DURATION_HOURS,
            defaultWalkInCapacity: DEFAULT_WALK_IN_CAPACITY,
            defaultPickNDropCapacity: DEFAULT_PICK_N_DROP_CAPACITY,
            defaultHomeServiceCapacity: DEFAULT_HOME_SERVICE_CAPACITY,
            slots: defaultSlots,
        };
    }

    const row = timingQuery.rows[0];
    const isOpen24x7 = Boolean(row.isOpen24x7);
    const openingTime = isOpen24x7 ? null : formatDbTime(row.openingTime);
    const closingTime = isOpen24x7 ? null : formatDbTime(row.closingTime);

    const slots = generate2HourSlots({
        isOpen24x7,
        openingTime: openingTime || "09:00",
        closingTime: closingTime || "21:00",
        defaultWalkInCapacity: row.defaultWalkInCapacity,
        defaultPickNDropCapacity: row.defaultPickNDropCapacity,
        defaultHomeServiceCapacity: row.defaultHomeServiceCapacity,
        overrides,
    });

    return {
        serviceCenterId: resolvedCenterId,
        isConfigured: true,
        isOpen24x7,
        openingTime,
        closingTime,
        openDays: row.openDays || DAYS_OF_WEEK,
        slotDurationHours: row.slotDurationHours || SLOT_DURATION_HOURS,
        defaultWalkInCapacity: row.defaultWalkInCapacity,
        defaultPickNDropCapacity: row.defaultPickNDropCapacity,
        defaultHomeServiceCapacity: row.defaultHomeServiceCapacity,
        updatedAt: row.updatedAt,
        slots,
    };
};

export const saveServiceCenterTimingSlots = async ({
    userId,
    serviceCenterId = null,
    isOpen24x7 = false,
    openingTime = null,
    closingTime = null,
    openDays = null,
    defaultWalkInCapacity = DEFAULT_WALK_IN_CAPACITY,
    defaultPickNDropCapacity = DEFAULT_PICK_N_DROP_CAPACITY,
    defaultHomeServiceCapacity = DEFAULT_HOME_SERVICE_CAPACITY,
    slots = [],
}) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        let resolvedCenterId = serviceCenterId;
        if (!resolvedCenterId) {
            const centerRes = await client.query(
                `SELECT service_center_id FROM service_centers
                 WHERE user_id=$1 AND is_active=TRUE
                 ORDER BY created_at, service_center_id LIMIT 1 FOR UPDATE`,
                [userId]
            );
            if (!centerRes.rowCount) {
                await client.query("ROLLBACK");
                return "center_not_found";
            }
            resolvedCenterId = Number(centerRes.rows[0].service_center_id);
        } else {
            const centerRes = await client.query(
                `SELECT service_center_id FROM service_centers
                 WHERE service_center_id=$1 AND user_id=$2 AND is_active=TRUE FOR UPDATE`,
                [resolvedCenterId, userId]
            );
            if (!centerRes.rowCount) {
                await client.query("ROLLBACK");
                return "center_not_found";
            }
        }

        const is24x7 = Boolean(isOpen24x7);
        let validOpeningTime = null;
        let validClosingTime = null;

        if (!is24x7) {
            if (!openingTime || !closingTime) {
                await client.query("ROLLBACK");
                return "missing_timings";
            }

            const openMin = timeToMinutes(openingTime);
            const closeMin = timeToMinutes(closingTime);

            if (openMin === null || closeMin === null) {
                await client.query("ROLLBACK");
                return "invalid_time_format";
            }

            if (closeMin <= openMin) {
                await client.query("ROLLBACK");
                return "closing_must_be_after_opening";
            }

            const diffMin = closeMin - openMin;
            if (diffMin < 120) {
                await client.query("ROLLBACK");
                return "min_two_hours_required";
            }

            if (diffMin % 120 !== 0) {
                await client.query("ROLLBACK");
                return "slots_must_be_two_hours_multiples";
            }

            validOpeningTime = `${minutesToTime(openMin)}:00`;
            validClosingTime = `${minutesToTime(closeMin)}:00`;
        }

        // Validate open days
        let sanitizedOpenDays = DAYS_OF_WEEK;
        if (Array.isArray(openDays) && openDays.length) {
            const filteredDays = openDays
                .map((d) => String(d || "").trim().toUpperCase())
                .filter((d) => DAYS_OF_WEEK.includes(d));
            if (filteredDays.length) {
                sanitizedOpenDays = [...new Set(filteredDays)];
            }
        }

        // Validate capacities
        const walkInCap = Math.max(0, Number.isInteger(Number(defaultWalkInCapacity)) ? Number(defaultWalkInCapacity) : DEFAULT_WALK_IN_CAPACITY);
        const pickNDropCap = Math.max(0, Number.isInteger(Number(defaultPickNDropCapacity)) ? Number(defaultPickNDropCapacity) : DEFAULT_PICK_N_DROP_CAPACITY);
        const homeServiceCap = Math.max(0, Number.isInteger(Number(defaultHomeServiceCapacity)) ? Number(defaultHomeServiceCapacity) : DEFAULT_HOME_SERVICE_CAPACITY);

        // Upsert into service_center_timing_slots
        await client.query(
            `INSERT INTO service_center_timing_slots (
                service_center_id, is_open_24x7, opening_time, closing_time, open_days,
                slot_duration_hours, default_walk_in_capacity, default_pick_n_drop_capacity, default_home_service_capacity,
                updated_at
             ) VALUES ($1, $2, $3, $4, $5, 2, $6, $7, $8, CURRENT_TIMESTAMP)
             ON CONFLICT (service_center_id) DO UPDATE SET
                is_open_24x7 = EXCLUDED.is_open_24x7,
                opening_time = EXCLUDED.opening_time,
                closing_time = EXCLUDED.closing_time,
                open_days = EXCLUDED.open_days,
                default_walk_in_capacity = EXCLUDED.default_walk_in_capacity,
                default_pick_n_drop_capacity = EXCLUDED.default_pick_n_drop_capacity,
                default_home_service_capacity = EXCLUDED.default_home_service_capacity,
                updated_at = CURRENT_TIMESTAMP`,
            [
                resolvedCenterId,
                is24x7,
                validOpeningTime,
                validClosingTime,
                sanitizedOpenDays,
                walkInCap,
                pickNDropCap,
                homeServiceCap,
            ]
        );

        // Remove old overrides and insert new custom slots if provided
        await client.query("DELETE FROM service_center_slot_overrides WHERE service_center_id=$1", [resolvedCenterId]);

        if (Array.isArray(slots) && slots.length) {
            for (const slot of slots) {
                const startStr = slot.startTime || slot.start_time;
                const endStr = slot.endTime || slot.end_time;
                if (!startStr || !endStr) continue;

                const startMin = timeToMinutes(startStr);
                const endMin = timeToMinutes(endStr);
                if (startMin === null || endMin === null || endMin - startMin !== 120) {
                    await client.query("ROLLBACK");
                    return "slots_must_have_two_hours_difference";
                }

                // If not 24x7, verify slot falls within operating hours
                if (!is24x7) {
                    const openMin = timeToMinutes(validOpeningTime);
                    const closeMin = timeToMinutes(validClosingTime);
                    if (startMin < openMin || endMin > closeMin) {
                        await client.query("ROLLBACK");
                        return "slot_outside_operating_hours";
                    }
                }

                const sWalkIn = slot.walkInCapacity !== undefined && slot.walkInCapacity !== null
                    ? Math.max(0, parseInt(slot.walkInCapacity, 10))
                    : null;
                const sPickNDrop = slot.pickNDropCapacity !== undefined && slot.pickNDropCapacity !== null
                    ? Math.max(0, parseInt(slot.pickNDropCapacity, 10))
                    : null;
                const sHome = slot.homeServiceCapacity !== undefined && slot.homeServiceCapacity !== null
                    ? Math.max(0, parseInt(slot.homeServiceCapacity, 10))
                    : null;
                const sAvailable = slot.isAvailable !== undefined ? Boolean(slot.isAvailable) : true;

                await client.query(
                    `INSERT INTO service_center_slot_overrides (
                        service_center_id, start_time, end_time, walk_in_capacity, pick_n_drop_capacity, home_service_capacity, is_available
                     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
                     ON CONFLICT (service_center_id, start_time, end_time) DO UPDATE SET
                        walk_in_capacity = EXCLUDED.walk_in_capacity,
                        pick_n_drop_capacity = EXCLUDED.pick_n_drop_capacity,
                        home_service_capacity = EXCLUDED.home_service_capacity,
                        is_available = EXCLUDED.is_available,
                        updated_at = CURRENT_TIMESTAMP`,
                    [
                        resolvedCenterId,
                        `${minutesToTime(startMin)}:00`,
                        `${minutesToTime(endMin)}:00`,
                        sWalkIn,
                        sPickNDrop,
                        sHome,
                        sAvailable,
                    ]
                );
            }
        }

        await client.query("COMMIT");
        return { status: "saved", serviceCenterId: resolvedCenterId };
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
};
