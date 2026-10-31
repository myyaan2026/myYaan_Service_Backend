import pool from "../../config/db.js";
import { resolveMediaReference } from "../media/mediaModel.js";

const serviceSelect = `SELECT service_id::INTEGER AS "serviceId", service_code AS "serviceCode",
    service_name AS "serviceName", service_type AS "serviceType" FROM service_types`;
const centerSelect = `SELECT service_center_id::INTEGER AS "serviceCenterId",
    service_center_name AS "serviceCenterName",
    COALESCE(service_center_pic_media_code, service_center_pic_id::text) AS "mediaId",
    COALESCE(service_center_pic_media_code, service_center_pic_id::text) AS "serviceCenterPicId",
    service_center_pic_url AS "serviceCenterPicUrl",
    address_line_1 AS "addressLine1", address_line_2 AS "addressLine2",
    city, state, pincode, latitude, longitude, is_active AS "isActive",
    created_at AS "createdAt", updated_at AS "updatedAt" FROM service_centers`;

export const getEnabledServices = async (serviceId = null) => {
    const result = await pool.query(
        `${serviceSelect} WHERE is_enabled=TRUE AND is_globally_enabled=TRUE AND ($1::int IS NULL OR service_id=$1)
         ORDER BY service_type, service_name`,
        [serviceId]
    );
    return serviceId ? (result.rows[0] ?? null) : result.rows;
};

export const getServicePartnerOnboarding = async (userId) => {
    const result = await pool.query(
        `SELECT users.is_profile_updated AS "isProfileUpdated",
                COALESCE(onboarding.is_personal_details_completed,FALSE) AS "isPersonalDetailsCompleted",
                COALESCE(onboarding.is_service_center_details_completed,FALSE) AS "isServiceCenterDetailsCompleted",
                COALESCE(onboarding.is_services_completed,FALSE) AS "isServicesCompleted"
         FROM users JOIN roles ON roles.role_id=users.role_id AND roles.code='service_partner'
         LEFT JOIN service_partner_onboarding onboarding ON onboarding.user_id=users.user_id
         WHERE users.user_id=$1 AND users.is_verified=TRUE`,
        [userId]
    );
    return result.rows[0] ?? null;
};

export const getServiceCenters = async (userId) => {
    const result = await pool.query(
        `${centerSelect} WHERE user_id=$1 AND is_active=TRUE ORDER BY updated_at DESC`, [userId]
    );
    return result.rows;
};

export const getServiceCenter = async (userId, serviceCenterId) => {
    const result = await pool.query(
        `${centerSelect} WHERE user_id=$1 AND service_center_id=$2 AND is_active=TRUE`,
        [userId, serviceCenterId]
    );
    return result.rows[0] ?? null;
};

export const getMyServiceCenter = async (userId) => {
    const result = await pool.query(
        `${centerSelect} WHERE user_id=$1 AND is_active=TRUE
         ORDER BY created_at, service_center_id LIMIT 1`,
        [userId]
    );
    return result.rows[0] ?? null;
};

const syncOnboarding = async (client, userId) => {
    await client.query(
        `INSERT INTO service_partner_onboarding (user_id) VALUES ($1)
         ON CONFLICT (user_id) DO NOTHING`, [userId]
    );
    await client.query(
        `UPDATE service_partner_onboarding SET
            is_personal_details_completed=EXISTS(
                SELECT 1 FROM user_profiles WHERE user_id=$1 AND is_completed=TRUE),
            is_service_center_details_completed=EXISTS(
                SELECT 1 FROM service_centers WHERE user_id=$1 AND is_active=TRUE),
            is_services_completed=EXISTS(
                SELECT 1 FROM service_center_services mapping
                JOIN service_centers center ON center.service_center_id=mapping.service_center_id
                WHERE center.user_id=$1 AND center.is_active=TRUE),
            updated_at=CURRENT_TIMESTAMP WHERE user_id=$1`, [userId]
    );
    await client.query(
        `UPDATE users SET is_profile_updated=onboarding.is_personal_details_completed
                AND onboarding.is_service_center_details_completed AND onboarding.is_services_completed,
                updated_at=CURRENT_TIMESTAMP
         FROM service_partner_onboarding onboarding
         WHERE users.user_id=onboarding.user_id AND users.user_id=$1`, [userId]
    );
};

const withPartner = async (userId, action) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const partner = await client.query(
            `SELECT 1 FROM users JOIN roles ON roles.role_id=users.role_id
             WHERE users.user_id=$1 AND roles.code='service_partner'
               AND users.is_verified=TRUE AND users.is_login_enabled=TRUE FOR UPDATE`, [userId]
        );
        if (!partner.rowCount) { await client.query("ROLLBACK"); return { status: "partner_not_found" }; }
        const result = await action(client);
        if (result?.status && !["saved","created"].includes(result.status)) {
            await client.query("ROLLBACK"); return result;
        }
        await syncOnboarding(client, userId);
        await client.query("COMMIT");
        return result;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
};

const resolveCenterMedia = async (details) => {
    let picId = null;
    let picCode = null;
    let picUrl = details.serviceCenterPicUrl || null;

    if (details.serviceCenterPicId) {
        const resolved = await resolveMediaReference(details.serviceCenterPicId);
        if (!resolved) {
            return { status: "media_not_found" };
        }
        picId = resolved.numericId;
        picCode = resolved.mediaCode;
        picUrl = resolved.url;
    }
    return { status: "ok", picId, picCode, picUrl };
};

export const createServiceCenter = (details) => withPartner(details.userId, async (client) => {
    const media = await resolveCenterMedia(details);
    if (media.status === "media_not_found") return media;
    const result = await client.query(
        `INSERT INTO service_centers (user_id,service_center_name,service_center_pic_id,
            service_center_pic_media_code,service_center_pic_url,address_line_1,
            address_line_2,city,state,pincode,latitude,longitude)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING service_center_id::INTEGER AS "serviceCenterId"`,
        [
            details.userId, details.serviceCenterName, media.picId, media.picCode, media.picUrl,
            details.addressLine1, details.addressLine2, details.city, details.state, details.pincode,
            details.latitude, details.longitude,
        ]
    );
    return { status: "created", ...result.rows[0] };
});

export const updateServiceCenter = (details) => withPartner(details.userId, async (client) => {
    const media = await resolveCenterMedia(details);
    if (media.status === "media_not_found") return media;
    const result = await client.query(
        `UPDATE service_centers
         SET service_center_name=$2,
             service_center_pic_id=COALESCE($3, service_center_pic_id),
             service_center_pic_media_code=COALESCE($4, service_center_pic_media_code),
             service_center_pic_url=COALESCE($5, service_center_pic_url),
             address_line_1=$6,address_line_2=$7,city=$8,state=$9,pincode=$10,
             latitude=$11,longitude=$12,updated_at=CURRENT_TIMESTAMP
         WHERE user_id=$1 AND service_center_id=$13 AND is_active=TRUE RETURNING service_center_id`,
        [
            details.userId, details.serviceCenterName, media.picId, media.picCode, media.picUrl,
            details.addressLine1, details.addressLine2, details.city, details.state, details.pincode,
            details.latitude, details.longitude, details.serviceCenterId,
        ]
    );
    return result.rowCount ? { status: "saved" } : { status: "center_not_found" };
});

export const saveMyServiceCenter = (details) => withPartner(details.userId, async (client) => {
    const media = await resolveCenterMedia(details);
    if (media.status === "media_not_found") return media;

    const existing = await client.query(
        `SELECT service_center_id FROM service_centers
         WHERE user_id=$1 AND is_active=TRUE
         ORDER BY created_at, service_center_id LIMIT 1 FOR UPDATE`,
        [details.userId]
    );

    if (!existing.rowCount) {
        const created = await client.query(
            `INSERT INTO service_centers (user_id,service_center_name,service_center_pic_id,
                service_center_pic_media_code,service_center_pic_url,address_line_1,
                address_line_2,city,state,pincode,latitude,longitude)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             RETURNING service_center_id::INTEGER AS "serviceCenterId"`,
            [
                details.userId, details.serviceCenterName, media.picId, media.picCode, media.picUrl,
                details.addressLine1, details.addressLine2, details.city, details.state, details.pincode,
                details.latitude, details.longitude,
            ]
        );
        return { status: "created", ...created.rows[0] };
    }
    const serviceCenterId = Number(existing.rows[0].service_center_id);
    await client.query(
        `UPDATE service_centers
         SET service_center_name=$2,
             service_center_pic_id=COALESCE($3, service_center_pic_id),
             service_center_pic_media_code=COALESCE($4, service_center_pic_media_code),
             service_center_pic_url=COALESCE($5, service_center_pic_url),
             address_line_1=$6,address_line_2=$7,city=$8,state=$9,pincode=$10,
             latitude=$11,longitude=$12,updated_at=CURRENT_TIMESTAMP
         WHERE user_id=$1 AND service_center_id=$13`,
        [
            details.userId, details.serviceCenterName, media.picId, media.picCode, media.picUrl,
            details.addressLine1, details.addressLine2, details.city, details.state, details.pincode,
            details.latitude, details.longitude, serviceCenterId,
        ]
    );
    return { status: "saved", serviceCenterId };
});

export const getSelectedServices = async (userId, serviceCenterId) => {
    const result = await pool.query(
        `${serviceSelect} JOIN service_center_services mapping ON mapping.service_type_id=service_types.service_id
         JOIN service_centers center ON center.service_center_id=mapping.service_center_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE
         ORDER BY service_name`, [userId, serviceCenterId]
    );
    return result.rows;
};

export const getServicesForPartner = async (userId, requestedServiceCenterId = null) => {
    const result = await pool.query(
        `WITH partner_center AS (
            SELECT service_center_id
            FROM service_centers
            WHERE user_id=$1 AND is_active=TRUE
              AND ($2::bigint IS NULL OR service_center_id=$2)
            ORDER BY created_at, service_center_id
            LIMIT 1
         )
         SELECT (SELECT service_center_id::INTEGER FROM partner_center) AS "serviceCenterId",
                service_types.service_id::INTEGER AS "serviceId",
                service_types.service_code AS "serviceCode",
                service_types.service_name AS "serviceName",
                service_types.service_type AS "serviceType",
                service_types.service_description AS "serviceDescription",
                service_types.vehicle_category AS "vehicleCategory",
                service_types.is_enabled AS "isEnabled",
                service_types.is_globally_enabled AS "isGloballyEnabled",
                EXISTS (
                    SELECT 1
                    FROM service_center_services mapping
                    JOIN partner_center center
                      ON center.service_center_id=mapping.service_center_id
                    WHERE mapping.service_type_id=service_types.service_id
                ) AS "isSelected",
                (
                    SELECT mapping.created_at
                    FROM service_center_services mapping
                    JOIN partner_center center
                      ON center.service_center_id=mapping.service_center_id
                    WHERE mapping.service_type_id=service_types.service_id
                    LIMIT 1
                ) AS "submittedAt",
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'subServiceId', sub.sub_service_id,
                        'subServiceCode', sub.sub_service_code,
                        'subServiceName', sub.sub_service_name,
                        'subServiceDescription', sub.sub_service_description,
                        'isEnabled', sub.is_enabled,
                        'requiresDistance', sub.sub_service_code IN ('HOME_SERVICE', 'PICK_N_DROP'),
                        'distanceKm', (
                            SELECT selected.distance_km
                            FROM service_center_sub_services selected
                            JOIN partner_center center ON center.service_center_id=selected.service_center_id
                            WHERE selected.service_id=service_types.service_id
                              AND selected.sub_service_id=sub.sub_service_id
                            LIMIT 1
                        ),
                        'isSelected', EXISTS (
                            SELECT 1 FROM service_center_sub_services selected
                            JOIN partner_center center ON center.service_center_id=selected.service_center_id
                            WHERE selected.service_id=service_types.service_id
                              AND selected.sub_service_id=sub.sub_service_id
                        )
                    ) ORDER BY sub.sub_service_name)
                    FROM service_sub_types sub
                    WHERE sub.service_id=service_types.service_id AND sub.is_globally_enabled=TRUE
                      AND (sub.is_enabled=TRUE OR EXISTS (
                          SELECT 1 FROM service_center_sub_services selected
                          JOIN partner_center center ON center.service_center_id=selected.service_center_id
                          WHERE selected.service_id=service_types.service_id
                            AND selected.sub_service_id=sub.sub_service_id
                      ))
                ), '[]'::json) AS "subServices"
                ,(
                    SELECT selected.distance_km
                    FROM service_center_sub_services selected
                    JOIN partner_center center ON center.service_center_id=selected.service_center_id
                    JOIN service_sub_types sub ON sub.sub_service_id=selected.sub_service_id
                    WHERE selected.service_id=service_types.service_id
                      AND sub.sub_service_code='HOME_SERVICE'
                    LIMIT 1
                ) AS "homeServiceDistanceKm"
                ,(
                    SELECT selected.distance_km
                    FROM service_center_sub_services selected
                    JOIN partner_center center ON center.service_center_id=selected.service_center_id
                    JOIN service_sub_types sub ON sub.sub_service_id=selected.sub_service_id
                    WHERE selected.service_id=service_types.service_id
                      AND sub.sub_service_code='PICK_N_DROP'
                    LIMIT 1
                ) AS "pickNDropDistanceKm"
                ,COALESCE((
                    SELECT json_agg(json_build_object(
                        'serviceOptionId', option.service_option_id,
                        'serviceOptionCode', option.service_option_code,
                        'serviceOptionName', option.service_option_name,
                        'serviceOptionDescription', option.service_option_description,
                        'isEnabled', option.is_enabled
                    ) ORDER BY option.display_order)
                    FROM (
                        SELECT DISTINCT ON (o.service_option_code)
                            o.service_option_id,
                            o.service_option_code,
                            o.service_option_name,
                            o.service_option_description,
                            o.is_enabled,
                            o.display_order
                        FROM service_options o
                        WHERE o.service_id=service_types.service_id
                          AND o.is_globally_enabled=TRUE
                          AND service_types.service_code NOT IN ('PUNCTURE', 'RUNNING_REPAIR')
                          AND (
                              service_types.service_code NOT IN ('BIKE_SERVICE', 'CAR_SERVICE')
                              OR o.service_option_code NOT IN ('PUNCTURE', 'RUNNING_REPAIR')
                          )
                          AND (o.is_enabled=TRUE OR EXISTS (
                              SELECT 1 FROM service_partner_price_configs cfg
                              JOIN partner_center center ON center.service_center_id=cfg.service_center_id
                              WHERE cfg.service_id=service_types.service_id
                                AND cfg.service_option_id=o.service_option_id
                          ))
                        ORDER BY o.service_option_code, o.display_order, o.service_option_id
                    ) option
                ), '[]'::json) AS "serviceOptions"
                ,CASE
                    WHEN service_types.vehicle_category = 'BIKE' THEN json_build_array('BIKE')
                    WHEN service_types.vehicle_category = 'CAR' THEN json_build_array('CAR')
                    WHEN service_types.vehicle_category = 'ANY' THEN json_build_array('BIKE', 'CAR')
                    ELSE '[]'::json
                END AS "vehicleTypes"
                ,CASE
                    WHEN service_types.service_code = 'PUNCTURE' THEN json_build_array('TUBELESS', 'TUBE')
                    ELSE '[]'::json
                END AS "tyreTypes"
                ,COALESCE((
                    SELECT json_agg(DISTINCT support.vehicle_category ORDER BY support.vehicle_category)
                    FROM service_center_vehicle_supports support
                    JOIN partner_center center ON center.service_center_id=support.service_center_id
                    WHERE support.service_id=service_types.service_id
                ), CASE
                    WHEN EXISTS (
                        SELECT 1 FROM service_center_services mapping
                        JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                        WHERE mapping.service_type_id=service_types.service_id
                    ) AND service_types.vehicle_category IN ('BIKE', 'CAR')
                    THEN json_build_array(service_types.vehicle_category)
                    ELSE '[]'::json
                END) AS "selectedVehicleTypes"
                ,COALESCE((
                    SELECT json_agg(DISTINCT tyre ORDER BY tyre)
                    FROM service_center_vehicle_supports support
                    JOIN partner_center center ON center.service_center_id=support.service_center_id
                    CROSS JOIN unnest(support.tyre_types) AS tyre
                    WHERE support.service_id=service_types.service_id
                ), '[]'::json) AS "selectedTyreTypes"
                ,COALESCE((
                    SELECT json_agg(json_build_object(
                        'vehicleCategory', support.vehicle_category,
                        'tyreTypes', support.tyre_types
                    ) ORDER BY support.vehicle_category)
                    FROM service_center_vehicle_supports support
                    JOIN partner_center center ON center.service_center_id=support.service_center_id
                    WHERE support.service_id=service_types.service_id
                ), CASE
                    WHEN EXISTS (
                        SELECT 1 FROM service_center_services mapping
                        JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                        WHERE mapping.service_type_id=service_types.service_id
                    ) AND service_types.vehicle_category IN ('BIKE', 'CAR')
                    THEN json_build_array(json_build_object('vehicleCategory', service_types.vehicle_category, 'tyreTypes', '[]'::json))
                    ELSE '[]'::json
                END) AS "vehicleSupports"
                ,'[]'::json AS "vehicleModels"
         FROM service_types
         WHERE service_types.is_globally_enabled=TRUE AND (
             service_types.is_enabled=TRUE OR EXISTS (
                 SELECT 1 FROM service_center_services mapping
                 JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                 WHERE mapping.service_type_id=service_types.service_id
             )
         )
         ORDER BY service_types.service_type, service_types.service_name`,
        [userId, requestedServiceCenterId]
    );
    return result.rows;
};

export const getServiceDetailsForPartner = async ({ userId, serviceCenterId = null, serviceId }) => {
    const services = await getServicesForPartner(userId, serviceCenterId);
    const service = services.find((item) => item.serviceId === serviceId && item.isSelected);
    if (!service) return null;

    const formatDate = (dateStr) => {
        if (!dateStr) return null;
        const d = new Date(dateStr);
        if (Number.isNaN(d.getTime())) return null;
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const day = d.getDate();
        const month = months[d.getMonth()];
        const year = d.getFullYear();
        let hours = d.getHours();
        const minutes = String(d.getMinutes()).padStart(2, "0");
        const ampm = hours >= 12 ? "PM" : "AM";
        hours = hours % 12;
        hours = hours ? hours : 12;
        return `${day} ${month} ${year}, ${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
    };

    const selectedSubServices = (service.subServices || [])
        .filter((sub) => sub.isSelected)
        .map((sub) => sub.subServiceName);

    const vehicleTypeMap = {
        BIKE: "Bike",
        CAR: "Car",
    };
    const tyreTypeMap = {
        TUBELESS: "Tubeless Tyre",
        TUBE: "Tube Tyre",
        WITH_TUBE: "Tube Tyre",
    };

    const selectedVehicleTypes = (service.selectedVehicleTypes || []).map((vt) => vehicleTypeMap[vt] || vt);
    const selectedTyreTypes = (service.selectedTyreTypes || []).map((tt) => tyreTypeMap[tt] || tt);

    return {
        ...service,
        status: service.isEnabled && service.isGloballyEnabled ? "Active" : "Inactive",
        submittedOn: formatDate(service.submittedAt),
        serviceTypeSummary: selectedSubServices.join(", "),
        vehicleTypeSummary: selectedVehicleTypes.join(", "),
        tyreTypeSummary: selectedTyreTypes.join(", "),
        selectedSubServices,
        selectedVehicleTypes,
        selectedTyreTypes,
    };
};

export const saveServiceOffers = ({ userId, serviceCenterId, serviceIds }) =>
    withPartner(userId, async (client) => {
        const center = await client.query(
            `SELECT 1 FROM service_centers WHERE user_id=$1 AND service_center_id=$2
             AND is_active=TRUE FOR UPDATE`, [userId, serviceCenterId]
        );
        if (!center.rowCount) return { status: "center_not_found" };
        const services = await client.query(
            `SELECT service_id FROM service_types WHERE service_id=ANY($1::int[]) AND is_enabled=TRUE AND is_globally_enabled=TRUE`, [serviceIds]
        );
        if (services.rowCount !== serviceIds.length) return { status: "invalid_services" };
        await client.query("DELETE FROM service_center_services WHERE service_center_id=$1", [serviceCenterId]);
        await client.query(
            `INSERT INTO service_center_services(service_center_id,service_type_id)
             SELECT $1,unnest($2::int[])`, [serviceCenterId, serviceIds]
        );
        return { status: "saved" };
    });

export const saveMyServiceOffers = async ({ userId, serviceIds }) => {
    const center = await getMyServiceCenter(userId);
    if (!center) return { status: "center_not_found" };
    return saveServiceOffers({ userId, serviceCenterId: center.serviceCenterId, serviceIds });
};

export const deleteMyServiceConfiguration = async ({ userId, serviceCenterId = null, serviceId }) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const center = await client.query(
            `SELECT service_center_id FROM service_centers
             WHERE user_id=$1 AND ($2::bigint IS NULL OR service_center_id=$2) AND is_active=TRUE
             ORDER BY created_at, service_center_id LIMIT 1`,
            [userId, serviceCenterId]
        );
        if (!center.rowCount) { await client.query("ROLLBACK"); return "center_not_found"; }
        const resolvedCenterId = Number(center.rows[0].service_center_id);

        const removed = await client.query(
            `DELETE FROM service_center_services
             WHERE service_center_id=$1 AND service_type_id=$2
             RETURNING service_type_id`, [resolvedCenterId, serviceId]
        );
        if (!removed.rowCount) { await client.query("ROLLBACK"); return "not_found"; }

        await client.query("DELETE FROM service_center_sub_services WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_vehicle_supports WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_bike_models WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_bike_companies WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_car_models WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_car_companies WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_partner_price_configs WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);

        await client.query(
            `UPDATE service_partner_onboarding SET is_services_completed=EXISTS(
                SELECT 1 FROM service_center_services mapping JOIN service_centers center
                  ON center.service_center_id=mapping.service_center_id
                WHERE center.user_id=$1 AND center.is_active=TRUE
            ), updated_at=CURRENT_TIMESTAMP WHERE user_id=$1`, [userId]
        );
        await client.query(
            `UPDATE users SET is_profile_updated=onboarding.is_personal_details_completed
                    AND onboarding.is_service_center_details_completed AND onboarding.is_services_completed,
                    updated_at=CURRENT_TIMESTAMP
             FROM service_partner_onboarding onboarding
             WHERE users.user_id=onboarding.user_id AND users.user_id=$1`, [userId]
        );
        await client.query("COMMIT"); return "deleted";
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
};

// Stores every offered service together with the delivery modes offered for it.
export const saveMyServiceConfigurations = async ({ userId, serviceCenterId, services, replaceAll = false }) =>
    withPartner(userId, async (client) => {
        const center = await client.query(
            `SELECT service_center_id FROM service_centers
             WHERE user_id=$1 AND ($2::bigint IS NULL OR service_center_id=$2) AND is_active=TRUE
             ORDER BY created_at, service_center_id LIMIT 1 FOR UPDATE`, [userId, serviceCenterId]
        );
        if (!center.rowCount) return { status: "center_not_found" };
        const resolvedCenterId = Number(center.rows[0].service_center_id);

        const serviceIds = services.map((service) => service.serviceId);
        const validServicesResult = await client.query(
            `SELECT service_id, service_code, vehicle_category, is_enabled, is_globally_enabled
             FROM service_types
             WHERE service_id=ANY($1::int[]) AND is_globally_enabled=TRUE
               AND (is_enabled=TRUE OR EXISTS (
                   SELECT 1 FROM service_center_services mapping
                   WHERE mapping.service_center_id=$2 AND mapping.service_type_id=service_types.service_id
               ))`,
            [serviceIds, resolvedCenterId]
        );
        if (validServicesResult.rowCount !== services.length) return { status: "invalid_services" };

        const validServicesMap = new Map(validServicesResult.rows.map((row) => [Number(row.service_id), row]));

        for (const service of services) {
            const dbSubServicesResult = await client.query(
                `SELECT sub_service_id, sub_service_code, sub_service_name, is_enabled, is_globally_enabled
                 FROM service_sub_types
                 WHERE service_id=$1 AND is_globally_enabled=TRUE
                   AND (is_enabled=TRUE OR EXISTS (
                       SELECT 1 FROM service_center_sub_services
                       WHERE service_center_id=$2 AND service_id=$1 AND sub_service_id=service_sub_types.sub_service_id
                   ))`,
                [service.serviceId, resolvedCenterId]
            );
            const dbSubServices = dbSubServicesResult.rows;
            const dbMapById = new Map(dbSubServices.map((row) => [Number(row.sub_service_id), row]));
            const dbMapByCode = new Map(dbSubServices.map((row) => [String(row.sub_service_code).toUpperCase(), row]));

            const inputItems = Array.isArray(service.subServices) && service.subServices.length
                ? service.subServices
                : (Array.isArray(service.subServiceIds) ? service.subServiceIds.map((id) => ({ subServiceId: id })) : []);

            const resolvedList = [];
            for (const item of inputItems) {
                let matched = null;
                if (item.subServiceId) {
                    matched = dbMapById.get(Number(item.subServiceId));
                } else if (item.subServiceCode) {
                    matched = dbMapByCode.get(String(item.subServiceCode).toUpperCase().trim());
                }

                if (!matched) {
                    return { status: "invalid_sub_services" };
                }

                const code = matched.sub_service_code;
                let distance = null;
                if (code === "WALK_IN") {
                    distance = null;
                } else if (code === "HOME_SERVICE") {
                    distance = item.distanceKm ?? item.homeDistance ?? service.homeServiceDistanceKm ?? null;
                    if (distance !== null && (!Number.isFinite(distance) || distance <= 0)) {
                        return { status: "invalid_distance", message: "Distance for Home Service must be greater than 0 km" };
                    }
                } else if (code === "PICK_N_DROP") {
                    distance = item.distanceKm ?? item.pickNDropDistance ?? service.pickNDropDistanceKm ?? null;
                    if (distance !== null && (!Number.isFinite(distance) || distance <= 0)) {
                        return { status: "invalid_distance", message: "Distance for Pick & Drop must be greater than 0 km" };
                    }
                }

                resolvedList.push({
                    subServiceId: Number(matched.sub_service_id),
                    subServiceCode: code,
                    distanceKm: distance,
                });
            }

            if (!resolvedList.length) {
                return { status: "invalid_sub_services" };
            }

            service.resolvedSubServices = resolvedList;
            service.subServiceIds = [...new Set(resolvedList.map((s) => s.subServiceId))];
        }

        if (replaceAll) {
            await client.query("DELETE FROM service_center_services WHERE service_center_id=$1", [resolvedCenterId]);
        }

        for (const service of services) {
            const serviceRow = validServicesMap.get(service.serviceId);
            const serviceCode = serviceRow.service_code;
            const category = serviceRow.vehicle_category;

            await client.query(
                `INSERT INTO service_center_services (service_center_id, service_type_id, created_at, updated_at)
                 VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                 ON CONFLICT (service_center_id, service_type_id)
                 DO UPDATE SET updated_at=CURRENT_TIMESTAMP`,
                [resolvedCenterId, service.serviceId]
            );

            await client.query(
                "DELETE FROM service_center_sub_services WHERE service_center_id=$1 AND service_id=$2",
                [resolvedCenterId, service.serviceId]
            );
            if (service.resolvedSubServices && service.resolvedSubServices.length) {
                for (const sub of service.resolvedSubServices) {
                    await client.query(
                        `INSERT INTO service_center_sub_services (service_center_id, service_id, sub_service_id, distance_km, updated_at)
                         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
                        [resolvedCenterId, service.serviceId, sub.subServiceId, sub.distanceKm]
                    );
                }
            }

            let vehicleCategories = [];
            let tyreTypes = [];

            if (serviceCode === "PUNCTURE") {
                vehicleCategories = (service.vehicleTypes || []).filter((v) => ["BIKE", "CAR"].includes(v));
                if (!vehicleCategories.length) vehicleCategories = ["BIKE", "CAR"];

                const tyreNorm = (t) => {
                    const upper = String(t).toUpperCase();
                    if (upper.includes("TUBELESS")) return "TUBELESS";
                    if (upper.includes("TUBE")) return "TUBE";
                    return null;
                };
                tyreTypes = [...new Set((service.tyreTypes || []).map(tyreNorm).filter(Boolean))];
                if (!tyreTypes.length) tyreTypes = ["TUBELESS", "TUBE"];
            } else if (serviceCode === "RUNNING_REPAIR") {
                vehicleCategories = (service.vehicleTypes || []).filter((v) => ["BIKE", "CAR"].includes(v));
                if (!vehicleCategories.length) vehicleCategories = ["BIKE", "CAR"];
                tyreTypes = [];
            } else if (category === "BIKE") {
                vehicleCategories = ["BIKE"];
                tyreTypes = [];
            } else if (category === "CAR") {
                vehicleCategories = ["CAR"];
                tyreTypes = [];
            } else {
                vehicleCategories = (service.vehicleTypes || []).filter((v) => ["BIKE", "CAR"].includes(v));
                if (!vehicleCategories.length) vehicleCategories = ["BIKE", "CAR"];
                tyreTypes = [];
            }

            await client.query(
                "DELETE FROM service_center_vehicle_supports WHERE service_center_id=$1 AND service_id=$2",
                [resolvedCenterId, service.serviceId]
            );
            for (const vCat of vehicleCategories) {
                await client.query(
                    `INSERT INTO service_center_vehicle_supports (service_center_id, service_id, vehicle_category, tyre_types, created_at, updated_at)
                     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                     ON CONFLICT (service_center_id, service_id, vehicle_category)
                     DO UPDATE SET tyre_types=EXCLUDED.tyre_types, updated_at=CURRENT_TIMESTAMP`,
                    [resolvedCenterId, service.serviceId, vCat, tyreTypes]
                );
            }

            for (const vehicle of service.vehicleModels ?? []) {
                const isBike = vehicle.vehicleCategory === "BIKE";
                const modelTable = isBike ? "bike_models" : "car_models";
                const modelId = isBike ? "bike_model_id" : "car_model_id";
                const companyId = isBike ? "bike_company_id" : "car_company_id";
                const companiesTable = isBike ? "service_center_bike_companies" : "service_center_car_companies";
                const modelsTable = isBike ? "service_center_bike_models" : "service_center_car_models";
                if (vehicle.modelIds?.length) {
                    await client.query(`INSERT INTO ${companiesTable}(service_center_id,service_id,${companyId})
                        SELECT DISTINCT $1,$2,${companyId} FROM ${modelTable} WHERE ${modelId}=ANY($3::int[])
                        ON CONFLICT DO NOTHING`,
                        [resolvedCenterId, service.serviceId, vehicle.modelIds]);
                    await client.query(`INSERT INTO ${modelsTable}(service_center_id,service_id,${companyId},${modelId})
                        SELECT $1,$2,${companyId},${modelId} FROM ${modelTable} WHERE ${modelId}=ANY($3::int[])
                        ON CONFLICT DO NOTHING`,
                        [resolvedCenterId, service.serviceId, vehicle.modelIds]);
                }
            }
        }
        return { status: "saved", serviceCenterId: resolvedCenterId };
    });

