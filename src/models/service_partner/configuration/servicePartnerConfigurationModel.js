import pool from "../../../config/db.js";

export const getServiceConfiguration = async ({ userId, serviceCenterId, serviceId }) => {
    const result = await pool.query(
        `SELECT type.service_id::INTEGER AS "serviceId", type.service_code AS "serviceCode", type.service_name AS "serviceName",
                COALESCE(json_agg(json_build_object(
                    'subServiceId', sub.sub_service_id, 'subServiceCode', sub.sub_service_code,
                    'subServiceName', sub.sub_service_name,
                    'requiresDistance', sub.sub_service_code IN ('HOME_SERVICE', 'PICK_N_DROP'),
                    'distanceKm', selected.distance_km,
                    'isSelected', selected.sub_service_id IS NOT NULL
                ) ORDER BY sub.sub_service_name) FILTER (WHERE sub.sub_service_id IS NOT NULL), '[]'::json) AS "subServices",
                (
                    SELECT s.distance_km FROM service_center_sub_services s
                    JOIN service_sub_types st ON st.sub_service_id = s.sub_service_id
                    WHERE s.service_center_id = center.service_center_id AND s.service_id = type.service_id AND st.sub_service_code = 'HOME_SERVICE'
                    LIMIT 1
                ) AS "homeServiceDistanceKm",
                (
                    SELECT s.distance_km FROM service_center_sub_services s
                    JOIN service_sub_types st ON st.sub_service_id = s.sub_service_id
                    WHERE s.service_center_id = center.service_center_id AND s.service_id = type.service_id AND st.sub_service_code = 'PICK_N_DROP'
                    LIMIT 1
                ) AS "pickNDropDistanceKm"
         FROM service_centers center
         JOIN service_center_services offered ON offered.service_center_id=center.service_center_id
         JOIN service_types type ON type.service_id=offered.service_type_id
         LEFT JOIN service_sub_types sub ON sub.service_id=type.service_id AND sub.is_enabled=TRUE
         LEFT JOIN service_center_sub_services selected ON selected.service_center_id=center.service_center_id
           AND selected.service_id=type.service_id AND selected.sub_service_id=sub.sub_service_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE AND type.service_id=$3
         GROUP BY type.service_id, center.service_center_id`, [userId, serviceCenterId, serviceId]
    );
    return result.rows[0] ?? null;
};

export const saveServiceConfiguration = async ({
    userId,
    serviceCenterId,
    serviceId,
    subServices = [],
    subServiceIds = [],
    homeServiceDistanceKm = null,
    pickNDropDistanceKm = null,
}) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const offered = await client.query(
            `SELECT type.service_code AS "serviceCode" FROM service_centers center
             JOIN service_center_services mapping ON mapping.service_center_id=center.service_center_id
             JOIN service_types type ON type.service_id=mapping.service_type_id
             WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE AND type.service_id=$3 FOR UPDATE`,
            [userId, serviceCenterId, serviceId]
        );
        if (!offered.rowCount) { await client.query("ROLLBACK"); return "center_or_service_not_found"; }

        const dbSubServicesResult = await client.query(
            `SELECT sub_service_id, sub_service_code FROM service_sub_types
             WHERE service_id=$1 AND is_enabled=TRUE`,
            [serviceId]
        );
        const dbSubServices = dbSubServicesResult.rows;
        const dbMapById = new Map(dbSubServices.map((row) => [Number(row.sub_service_id), row]));
        const dbMapByCode = new Map(dbSubServices.map((row) => [String(row.sub_service_code).toUpperCase(), row]));

        const inputItems = Array.isArray(subServices) && subServices.length
            ? subServices
            : (Array.isArray(subServiceIds) ? subServiceIds.map((id) => ({ subServiceId: id })) : []);

        const resolvedList = [];
        for (const item of inputItems) {
            let matched = null;
            if (item.subServiceId) matched = dbMapById.get(Number(item.subServiceId));
            else if (item.subServiceCode) matched = dbMapByCode.get(String(item.subServiceCode).toUpperCase().trim());

            if (!matched) {
                await client.query("ROLLBACK");
                return "invalid_sub_services";
            }

            const code = matched.sub_service_code;
            let distance = null;
            if (code === "WALK_IN") {
                distance = null;
            } else if (code === "HOME_SERVICE") {
                distance = item.distanceKm ?? item.homeDistance ?? homeServiceDistanceKm ?? null;
                if (distance !== null && (!Number.isFinite(distance) || distance <= 0)) {
                    await client.query("ROLLBACK");
                    return "invalid_distance";
                }
            } else if (code === "PICK_N_DROP") {
                distance = item.distanceKm ?? item.pickNDropDistance ?? pickNDropDistanceKm ?? null;
                if (distance !== null && (!Number.isFinite(distance) || distance <= 0)) {
                    await client.query("ROLLBACK");
                    return "invalid_distance";
                }
            }

            resolvedList.push({
                subServiceId: Number(matched.sub_service_id),
                distanceKm: distance,
            });
        }

        if (!resolvedList.length) {
            await client.query("ROLLBACK");
            return "invalid_sub_services";
        }

        await client.query("DELETE FROM service_center_sub_services WHERE service_center_id=$1 AND service_id=$2", [serviceCenterId, serviceId]);
        for (const sub of resolvedList) {
            await client.query(
                `INSERT INTO service_center_sub_services(service_center_id, service_id, sub_service_id, distance_km, updated_at)
                 VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
                [serviceCenterId, serviceId, sub.subServiceId, sub.distanceKm]
            );
        }
        await client.query("COMMIT"); return "saved";
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
};
