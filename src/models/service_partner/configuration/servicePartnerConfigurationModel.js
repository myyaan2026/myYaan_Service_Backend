import pool from "../../../config/db.js";

export const getServiceConfiguration = async ({ userId, serviceCenterId, serviceId }) => {
    const result = await pool.query(
        `SELECT type.service_id::INTEGER AS "serviceId", type.service_code AS "serviceCode", type.service_name AS "serviceName",
                COALESCE(json_agg(json_build_object(
                    'subServiceId', sub.sub_service_id, 'subServiceCode', sub.sub_service_code,
                    'subServiceName', sub.sub_service_name,
                    'isSelected', selected.sub_service_id IS NOT NULL
                ) ORDER BY sub.sub_service_name) FILTER (WHERE sub.sub_service_id IS NOT NULL), '[]'::json) AS "subServices"
         FROM service_centers center
         JOIN service_center_services offered ON offered.service_center_id=center.service_center_id
         JOIN service_types type ON type.service_id=offered.service_type_id
         LEFT JOIN service_sub_types sub ON sub.service_id=type.service_id AND sub.is_enabled=TRUE
         LEFT JOIN service_center_sub_services selected ON selected.service_center_id=center.service_center_id
           AND selected.service_id=type.service_id AND selected.sub_service_id=sub.sub_service_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE AND type.service_id=$3
         GROUP BY type.service_id`, [userId, serviceCenterId, serviceId]
    );
    return result.rows[0] ?? null;
};

export const saveServiceConfiguration = async ({ userId, serviceCenterId, serviceId, subServiceIds }) => {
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
        const valid = await client.query(
            `SELECT sub_service_id FROM service_sub_types
             WHERE service_id=$1 AND is_enabled=TRUE AND sub_service_id=ANY($2::int[])`,
            [serviceId, subServiceIds]
        );
        if (valid.rowCount !== subServiceIds.length) { await client.query("ROLLBACK"); return "invalid_sub_services"; }
        await client.query("DELETE FROM service_center_sub_services WHERE service_center_id=$1 AND service_id=$2", [serviceCenterId, serviceId]);
        await client.query(
            `INSERT INTO service_center_sub_services(service_center_id,service_id,sub_service_id)
             SELECT $1,$2,unnest($3::int[])`, [serviceCenterId, serviceId, subServiceIds]
        );
        await client.query("COMMIT"); return "saved";
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
};
