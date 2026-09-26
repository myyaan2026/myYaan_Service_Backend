import pool from "../../../config/db.js";

const catalog = (vehicleCategory) => vehicleCategory === "BIKE"
    ? { companyTable: "bike_companies", companyId: "bike_company_id", modelTable: "bike_models", modelId: "bike_model_id" }
    : { companyTable: "car_companies", companyId: "car_company_id", modelTable: "car_models", modelId: "car_model_id" };

const validCenterService = async (client, userId, serviceCenterId, serviceId) => {
    const result = await client.query(
        `SELECT type.service_code AS "serviceCode", type.vehicle_category AS "vehicleCategory"
         FROM service_centers center
         JOIN service_center_services offered ON offered.service_center_id=center.service_center_id
         JOIN service_types type ON type.service_id=offered.service_type_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE
           AND type.service_id=$3 FOR UPDATE`, [userId, serviceCenterId, serviceId]
    );
    return result.rows[0] ?? null;
};

export const getServicePricing = async ({ userId, serviceCenterId, serviceId, vehicleCategory }) => {
    const c = catalog(vehicleCategory);
    const result = await pool.query(
        `SELECT config.price_config_id::INTEGER AS "priceConfigId", config.service_option_id::INTEGER AS "serviceOptionId",
                option.service_option_code AS "serviceOptionCode", option.service_option_name AS "serviceOptionName",
                config.vehicle_category AS "vehicleCategory", config.tyre_type AS "tyreType",
                config.default_price::FLOAT AS "defaultPrice", config.pick_n_drop_charge::FLOAT AS "pickNDropCharge",
                config.home_service_charge::FLOAT AS "homeServiceCharge",
                COALESCE(json_agg(json_build_object(
                    'modelId', model.${c.modelId}, 'modelName', model.model_name,
                    'companyId', company.${c.companyId}, 'companyName', company.company_name,
                    'overridePrice', selected.override_price, 'effectivePrice', COALESCE(selected.override_price, config.default_price)
                ) ORDER BY company.company_name, model.model_name) FILTER (WHERE model.${c.modelId} IS NOT NULL), '[]'::json) AS models
         FROM service_partner_price_configs config
         JOIN service_centers center ON center.service_center_id=config.service_center_id
         LEFT JOIN service_options option ON option.service_option_id=config.service_option_id
         LEFT JOIN service_partner_price_models selected ON selected.price_config_id=config.price_config_id
         LEFT JOIN ${c.modelTable} model ON model.${c.modelId}=selected.vehicle_model_id
         LEFT JOIN ${c.companyTable} company ON company.${c.companyId}=model.${c.companyId}
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND config.service_id=$3
           AND config.vehicle_category=$4
         GROUP BY config.price_config_id, option.service_option_id
         ORDER BY option.service_option_name NULLS FIRST, config.tyre_type NULLS FIRST`,
        [userId, serviceCenterId, serviceId, vehicleCategory]
    );
    return result.rows;
};

export const getPricingCatalog = async ({ userId, serviceCenterId, serviceId, vehicleCategory }) => {
    const c = catalog(vehicleCategory);
    const result = await pool.query(
        `SELECT type.service_id::INTEGER AS "serviceId", type.service_code AS "serviceCode", type.service_name AS "serviceName",
                type.vehicle_category AS "serviceVehicleCategory",
                COALESCE((SELECT json_agg(json_build_object('serviceOptionId', option.service_option_id,
                    'serviceOptionCode', option.service_option_code, 'serviceOptionName', option.service_option_name)
                    ORDER BY option.display_order)
                    FROM service_options option
                    WHERE option.service_id=type.service_id AND option.is_enabled=TRUE
                      AND type.service_code IN ('BIKE_SERVICE','CAR_SERVICE')), '[]'::json) AS "serviceOptions",
                COALESCE((SELECT json_agg(json_build_object('companyId', company.${c.companyId}, 'companyName', company.company_name,
                    'models', models.items) ORDER BY company.company_name)
                    FROM ${c.companyTable} company
                    CROSS JOIN LATERAL (SELECT json_agg(json_build_object('modelId', model.${c.modelId}, 'modelName', model.model_name)
                        ORDER BY model.model_name) AS items FROM ${c.modelTable} model
                        WHERE model.${c.companyId}=company.${c.companyId} AND model.is_enabled=TRUE
                          AND model.vehicle_type=$4) models
                    WHERE company.is_enabled=TRUE AND models.items IS NOT NULL), '[]'::json) AS brands
         FROM service_centers center JOIN service_center_services offered ON offered.service_center_id=center.service_center_id
         JOIN service_types type ON type.service_id=offered.service_type_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE AND type.service_id=$3`,
        [userId, serviceCenterId, serviceId, vehicleCategory]
    );
    return result.rows[0] ?? null;
};

export const saveServicePricing = async ({ userId, serviceCenterId, serviceId, serviceOptionId, vehicleCategory, tyreType, defaultPrice, pickNDropCharge, homeServiceCharge, models }) => {
    const c = catalog(vehicleCategory); const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const service = await validCenterService(client, userId, serviceCenterId, serviceId);
        if (!service) { await client.query("ROLLBACK"); return "center_or_service_not_found"; }
        const requiresOption = ["BIKE_SERVICE", "CAR_SERVICE"].includes(service.serviceCode);
        if (requiresOption !== Boolean(serviceOptionId)) { await client.query("ROLLBACK"); return "invalid_service_option"; }
        if (service.vehicleCategory !== "ANY" && service.vehicleCategory !== vehicleCategory) { await client.query("ROLLBACK"); return "invalid_vehicle_category"; }
        if (service.serviceCode === "PUNCTURE" ? !tyreType : Boolean(tyreType)) { await client.query("ROLLBACK"); return "invalid_tyre_type"; }
        if (serviceOptionId) {
            const option = await client.query("SELECT 1 FROM service_options WHERE service_option_id=$1 AND service_id=$2 AND is_enabled=TRUE", [serviceOptionId, serviceId]);
            if (!option.rowCount) { await client.query("ROLLBACK"); return "invalid_service_option"; }
        }
        const modelIds = models.map((model) => model.modelId);
        const validModels = await client.query(`SELECT ${c.modelId} FROM ${c.modelTable} WHERE ${c.modelId}=ANY($1::int[]) AND is_enabled=TRUE AND vehicle_type=$2`, [modelIds, vehicleCategory]);
        if (validModels.rowCount !== modelIds.length) { await client.query("ROLLBACK"); return "invalid_models"; }
        const config = await client.query(
            `INSERT INTO service_partner_price_configs (service_center_id,service_id,service_option_id,vehicle_category,tyre_type,default_price,pick_n_drop_charge,home_service_charge)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (service_center_id,service_id,service_option_id,vehicle_category,tyre_type)
             DO UPDATE SET default_price=EXCLUDED.default_price,pick_n_drop_charge=EXCLUDED.pick_n_drop_charge,home_service_charge=EXCLUDED.home_service_charge,updated_at=CURRENT_TIMESTAMP
             RETURNING price_config_id`, [serviceCenterId, serviceId, serviceOptionId, vehicleCategory, tyreType, defaultPrice, pickNDropCharge, homeServiceCharge]
        );
        const configId = config.rows[0].price_config_id;
        await client.query("DELETE FROM service_partner_price_models WHERE price_config_id=$1", [configId]);
        if (models.length) await client.query(`INSERT INTO service_partner_price_models(price_config_id,vehicle_model_id,override_price)
            SELECT $1, item.model_id, item.override_price FROM jsonb_to_recordset($2::jsonb) AS item(model_id int, override_price numeric)`,
            [configId, JSON.stringify(models.map((model) => ({ model_id: model.modelId, override_price: model.overridePrice })))]);
        await client.query("COMMIT"); return "saved";
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
};
