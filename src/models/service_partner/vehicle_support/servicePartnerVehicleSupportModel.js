import pool from "../../../config/db.js";

const catalog = (vehicleCategory) => vehicleCategory === "BIKE"
    ? { companyTable: "bike_companies", modelTable: "bike_models", companyId: "bike_company_id", modelId: "bike_model_id", companyMap: "service_center_bike_companies", modelMap: "service_center_bike_models" }
    : { companyTable: "car_companies", modelTable: "car_models", companyId: "car_company_id", modelId: "car_model_id", companyMap: "service_center_car_companies", modelMap: "service_center_car_models" };

export const getVehicleCompanyCatalog = async (options) => {
    const vehicleCategory = typeof options === "string" ? options : options?.vehicleCategory;
    const userId = typeof options === "object" ? options?.userId : null;
    const serviceCenterId = typeof options === "object" ? options?.serviceCenterId : null;
    const serviceId = typeof options === "object" ? options?.serviceId : null;

    const c = catalog(vehicleCategory);
    const result = await pool.query(
        `WITH partner_center AS (
            SELECT service_center_id FROM service_centers
            WHERE ($1::bigint IS NULL OR user_id=$1)
              AND ($2::bigint IS NULL OR service_center_id=$2)
              AND is_active=TRUE
            ORDER BY created_at, service_center_id LIMIT 1
         )
         SELECT company.${c.companyId}::INTEGER AS "companyId",
                company.company_name AS "companyName",
                company.company_short_name AS "companyShortName",
                COALESCE(company.logo_media_code, company.logo_media_id::text) AS "logoMediaId",
                company.logo_url AS "logoUrl",
                EXISTS (
                    SELECT 1 FROM ${c.companyMap} mapping
                    JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                    WHERE mapping.${c.companyId}=company.${c.companyId}
                      AND ($3::bigint IS NULL OR mapping.service_id=$3)
                ) AS "isSupported",
                EXISTS (
                    SELECT 1 FROM ${c.companyMap} mapping
                    JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                    WHERE mapping.${c.companyId}=company.${c.companyId}
                      AND ($3::bigint IS NULL OR mapping.service_id=$3)
                ) AS "isSelected",
                EXISTS (
                    SELECT 1 FROM ${c.companyMap} mapping
                    JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                    WHERE mapping.${c.companyId}=company.${c.companyId}
                      AND ($3::bigint IS NULL OR mapping.service_id=$3)
                ) AS "isProvided"
         FROM ${c.companyTable} company
         WHERE company.is_enabled=TRUE
         ORDER BY company.company_name`,
        [userId, serviceCenterId, serviceId]
    );
    return result.rows;
};

export const getPartnerVehicleSupport = async ({ userId, serviceCenterId = null, serviceId }) => {
    const result = await pool.query(
        `WITH partner_center AS (
            SELECT service_center_id FROM service_centers
            WHERE user_id=$1 AND ($2::bigint IS NULL OR service_center_id=$2) AND is_active=TRUE
            ORDER BY created_at, service_center_id LIMIT 1
         )
         SELECT support.vehicle_category AS "vehicleCategory", support.tyre_types AS "tyreTypes",
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'companyId', company.bike_company_id,
                        'companyName', company.company_name,
                        'companyShortName', company.company_short_name,
                        'logoMediaId', COALESCE(company.logo_media_code, company.logo_media_id::text),
                        'logoUrl', company.logo_url
                    ) ORDER BY company.company_name)
                    FROM service_center_bike_companies mapping
                    JOIN bike_companies company ON company.bike_company_id=mapping.bike_company_id
                    JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                    WHERE support.vehicle_category='BIKE'
                      AND mapping.service_center_id=support.service_center_id
                      AND mapping.service_id=support.service_id
                ), '[]'::json) AS "bikeCompanies",
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'companyId', company.car_company_id,
                        'companyName', company.company_name,
                        'companyShortName', company.company_short_name,
                        'logoMediaId', COALESCE(company.logo_media_code, company.logo_media_id::text),
                        'logoUrl', company.logo_url
                    ) ORDER BY company.company_name)
                    FROM service_center_car_companies mapping
                    JOIN car_companies company ON company.car_company_id=mapping.car_company_id
                    JOIN partner_center center ON center.service_center_id=mapping.service_center_id
                    WHERE support.vehicle_category='CAR'
                      AND mapping.service_center_id=support.service_center_id
                      AND mapping.service_id=support.service_id
                ), '[]'::json) AS "carCompanies"
         FROM service_center_vehicle_supports support
         JOIN partner_center center ON center.service_center_id=support.service_center_id
         WHERE support.service_id=$3
         ORDER BY support.vehicle_category`,
        [userId, serviceCenterId, serviceId]
    );

    return result.rows.map((row) => {
        const companies = row.vehicleCategory === "BIKE" ? row.bikeCompanies : row.carCompanies;
        return {
            vehicleCategory: row.vehicleCategory,
            tyreTypes: row.tyreTypes,
            companies,
            companyIds: (companies || []).map((c) => c.companyId),
        };
    });
};

export const savePartnerVehicleSupport = async ({ userId, serviceCenterId = null, serviceId, vehicleSupports }) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const center = await client.query(
            `SELECT service_center_id FROM service_centers
             WHERE user_id=$1 AND ($2::bigint IS NULL OR service_center_id=$2) AND is_active=TRUE
             ORDER BY created_at, service_center_id LIMIT 1 FOR UPDATE`,
            [userId, serviceCenterId]
        );
        if (!center.rowCount) { await client.query("ROLLBACK"); return "center_or_service_not_found"; }
        const resolvedCenterId = Number(center.rows[0].service_center_id);

        const service = await client.query(
            `SELECT service_id, service_code AS "serviceCode", vehicle_category AS "vehicleCategory"
             FROM service_types
             WHERE service_id=$1 AND is_globally_enabled=TRUE AND is_enabled=TRUE`,
            [serviceId]
        );
        if (!service.rowCount) { await client.query("ROLLBACK"); return "center_or_service_not_found"; }
        const { serviceCode, vehicleCategory: serviceCategory } = service.rows[0];

        if (vehicleSupports.some((item) => serviceCategory !== "ANY" && item.vehicleCategory !== serviceCategory)) {
            await client.query("ROLLBACK"); return "invalid_vehicle_category";
        }
        if (serviceCode === "PUNCTURE") {
            if (vehicleSupports.some((item) => !item.tyreTypes.length || item.companyIds.length)) {
                await client.query("ROLLBACK"); return "invalid_support_details";
            }
        } else {
            if (vehicleSupports.some((item) => item.tyreTypes.length)) {
                await client.query("ROLLBACK"); return "invalid_support_details";
            }
        }

        for (const support of vehicleSupports) {
            const c = catalog(support.vehicleCategory);
            if (support.companyIds && support.companyIds.length) {
                const companies = await client.query(
                    `SELECT ${c.companyId} FROM ${c.companyTable} WHERE ${c.companyId}=ANY($1::int[]) AND is_enabled=TRUE`,
                    [support.companyIds]
                );
                if (companies.rowCount !== support.companyIds.length) {
                    await client.query("ROLLBACK");
                    return "invalid_companies";
                }
            }
        }

        await client.query(
            `INSERT INTO service_center_services(service_center_id, service_type_id, created_at, updated_at)
             VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             ON CONFLICT (service_center_id, service_type_id)
             DO UPDATE SET updated_at=CURRENT_TIMESTAMP`,
            [resolvedCenterId, serviceId]
        );

        await client.query("DELETE FROM service_center_vehicle_supports WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_bike_models WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_bike_companies WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_car_models WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);
        await client.query("DELETE FROM service_center_car_companies WHERE service_center_id=$1 AND service_id=$2", [resolvedCenterId, serviceId]);

        for (const support of vehicleSupports) {
            const c = catalog(support.vehicleCategory);
            await client.query(
                `INSERT INTO service_center_vehicle_supports(service_center_id, service_id, vehicle_category, tyre_types, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                 ON CONFLICT (service_center_id, service_id, vehicle_category)
                 DO UPDATE SET tyre_types=EXCLUDED.tyre_types, updated_at=CURRENT_TIMESTAMP`,
                [resolvedCenterId, serviceId, support.vehicleCategory, support.tyreTypes]
            );

            if (support.companyIds && support.companyIds.length) {
                await client.query(
                    `INSERT INTO ${c.companyMap}(service_center_id, service_id, ${c.companyId})
                     SELECT $1, $2, ${c.companyId} FROM ${c.companyTable} WHERE ${c.companyId}=ANY($3::int[])`,
                    [resolvedCenterId, serviceId, support.companyIds]
                );

                // Selecting a company automatically provides support for ALL enabled models of that company:
                await client.query(
                    `INSERT INTO ${c.modelMap}(service_center_id, service_id, ${c.companyId}, ${c.modelId})
                     SELECT $1, $2, model.${c.companyId}, model.${c.modelId}
                     FROM ${c.modelTable} model
                     WHERE model.${c.companyId}=ANY($3::int[]) AND model.is_enabled=TRUE AND model.vehicle_type=$4`,
                    [resolvedCenterId, serviceId, support.companyIds, support.vehicleCategory]
                );
            }
        }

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

        await client.query("COMMIT");
        return "saved";
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
};
