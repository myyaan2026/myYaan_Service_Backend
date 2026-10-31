import pool from "../../../config/db.js";
import { getMyServiceCenter } from "../servicePartnerModel.js";

const catalog = (vehicleCategory) => vehicleCategory === "BIKE"
    ? { companyTable: "bike_companies", companyId: "bike_company_id", modelTable: "bike_models", modelId: "bike_model_id", companyMap: "service_center_bike_companies", modelMap: "service_center_bike_models" }
    : { companyTable: "car_companies", companyId: "car_company_id", modelTable: "car_models", modelId: "car_model_id", companyMap: "service_center_car_companies", modelMap: "service_center_car_models" };

const normalizeTyreType = (value) => {
    if (!value) return null;
    const upper = String(value).trim().toUpperCase().replace(/[ -]+/g, "_");
    if (upper.includes("TUBELESS")) return "TUBELESS";
    if (upper.includes("TUBE")) return "WITH_TUBE";
    return null;
};

const validCenterService = async (client, userId, serviceCenterId, serviceId) => {
    const result = await client.query(
        `SELECT type.service_code AS "serviceCode", type.vehicle_category AS "vehicleCategory",
                type.service_id AS "serviceId", type.service_name AS "serviceName"
         FROM service_centers center
         JOIN service_center_services offered ON offered.service_center_id=center.service_center_id
         JOIN service_types type ON type.service_id=offered.service_type_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE
           AND type.service_id=$3 FOR UPDATE`, [userId, serviceCenterId, serviceId]
    );
    return result.rows[0] ?? null;
};

const formatMediaUrl = (url) => {
    if (!url) return url;
    // Strip absolute origin if present (e.g. http://localhost:3001/api/... -> /api/...)
    let path = url;
    if (path.startsWith("http://") || path.startsWith("https://")) {
        try {
            const parsed = new URL(path);
            path = parsed.pathname;
        } catch {
            // retain path
        }
    }
    // Ensure path begins with a single leading slash: "/api/media/med_..."
    const clean = path.replace(/^\/+/, "");
    return `/${clean}`;
};

export const getPricingCatalog = async ({ userId, serviceCenterId = null, serviceId, vehicleCategory = null, baseUrl = null }) => {
    let resolvedCenterId = serviceCenterId;
    if (!resolvedCenterId) {
        const center = await getMyServiceCenter(userId);
        if (!center) return null;
        resolvedCenterId = center.serviceCenterId;
    }

    const serviceQuery = await pool.query(
        `SELECT type.service_id::INTEGER AS "serviceId",
                type.service_code AS "serviceCode",
                type.service_name AS "serviceName",
                type.vehicle_category AS "serviceVehicleCategory"
         FROM service_centers center
         JOIN service_center_services offered ON offered.service_center_id=center.service_center_id
         JOIN service_types type ON type.service_id=offered.service_type_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND center.is_active=TRUE AND type.service_id=$3`,
        [userId, resolvedCenterId, serviceId]
    );
    if (!serviceQuery.rowCount) return null;
    const service = serviceQuery.rows[0];

    const category = vehicleCategory
        ? vehicleCategory.toUpperCase()
        : (service.serviceVehicleCategory === "ANY" ? "BIKE" : service.serviceVehicleCategory);

    const deliveryModesQuery = await pool.query(
        `SELECT sub.sub_service_id::INTEGER AS "subServiceId",
                sub.sub_service_code AS "subServiceCode",
                sub.sub_service_name AS "subServiceName",
                sub.sub_service_description AS "subServiceDescription",
                sub.sub_service_code IN ('HOME_SERVICE', 'PICK_N_DROP') AS "requiresDistance",
                selected.distance_km AS "distanceKm"
         FROM service_center_sub_services selected
         JOIN service_sub_types sub ON sub.sub_service_id=selected.sub_service_id
         WHERE selected.service_center_id=$1 AND selected.service_id=$2 AND sub.is_globally_enabled=TRUE
         ORDER BY sub.sub_service_name`,
        [resolvedCenterId, serviceId]
    );
    const deliveryModes = deliveryModesQuery.rows;

    if (service.serviceCode === "PUNCTURE") {
        const supportQuery = await pool.query(
            `SELECT vehicle_category AS "vehicleCategory", tyre_types AS "tyreTypes"
             FROM service_center_vehicle_supports
             WHERE service_center_id=$1 AND service_id=$2
             ORDER BY vehicle_category`,
            [resolvedCenterId, serviceId]
        );

        const supportedCategories = supportQuery.rows.map((r) => r.vehicleCategory);
        const tyreTypesList = [
            { tyreType: "TUBELESS", tyreTypeName: "Tubeless Tyre", description: "Puncture repair for tubeless tyres" },
            { tyreType: "WITH_TUBE", tyreTypeName: "Tube Tyre", description: "Puncture repair for tube tyres" },
        ];

        const existingPricing = await getServicePricing({
            userId,
            serviceCenterId: resolvedCenterId,
            serviceId,
            vehicleCategory: category,
        });

        return {
            serviceId: service.serviceId,
            serviceCode: service.serviceCode,
            serviceName: service.serviceName,
            serviceVehicleCategory: service.serviceVehicleCategory,
            vehicleCategory: category,
            supportedCategories,
            deliveryModes,
            tyreTypes: tyreTypesList,
            existingPricing,
        };
    }

    const c = catalog(category);

    const serviceOptionsQuery = await pool.query(
        `SELECT option.service_option_id::INTEGER AS "serviceOptionId",
                option.service_option_code AS "serviceOptionCode",
                option.service_option_name AS "serviceOptionName",
                option.service_option_description AS "serviceOptionDescription"
         FROM service_options option
         WHERE option.service_id=$1 AND option.is_enabled=TRUE AND option.is_globally_enabled=TRUE
           AND option.service_option_code NOT IN ('PUNCTURE', 'RUNNING_REPAIR')
         ORDER BY option.display_order, option.service_option_id`,
        [serviceId]
    );
    const serviceOptions = ["PUNCTURE", "RUNNING_REPAIR"].includes(service.serviceCode)
        ? []
        : serviceOptionsQuery.rows;

    const brandsQuery = await pool.query(
        `SELECT company.${c.companyId}::INTEGER AS "companyId",
                company.company_name AS "companyName",
                company.company_short_name AS "companyShortName",
                COALESCE(company.logo_media_code, company.logo_media_id::text) AS "logoMediaId",
                company.logo_url AS "logoUrl",
                EXISTS (
                    SELECT 1 FROM ${c.companyMap} mapping
                    WHERE mapping.service_center_id=$1 AND mapping.service_id=$2 AND mapping.${c.companyId}=company.${c.companyId}
                ) AS "isSupported",
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'modelId', model.${c.modelId},
                        'modelName', model.model_name,
                        'modelShortName', model.model_short_name,
                        'imageMediaId', COALESCE(model.image_media_code, model.image_media_id::text),
                        'imageUrl', model.image_url,
                        'vehicleType', model.vehicle_type,
                        'engineCc', model.engine_cc
                    ) ORDER BY model.model_name)
                    FROM ${c.modelTable} model
                    WHERE model.${c.companyId}=company.${c.companyId} AND model.is_enabled=TRUE AND model.vehicle_type=$3
                ), '[]'::json) AS models
         FROM ${c.companyTable} company
         WHERE company.is_enabled=TRUE
           AND (
               EXISTS (
                   SELECT 1 FROM ${c.companyMap} mapping
                   WHERE mapping.service_center_id=$1 AND mapping.service_id=$2 AND mapping.${c.companyId}=company.${c.companyId}
               )
               OR NOT EXISTS (
                   SELECT 1 FROM ${c.companyMap} mapping
                   WHERE mapping.service_center_id=$1 AND mapping.service_id=$2
               )
           )
         ORDER BY company.company_name`,
        [resolvedCenterId, serviceId, category]
    );

    const existingPricing = await getServicePricing({
        userId,
        serviceCenterId: resolvedCenterId,
        serviceId,
        vehicleCategory: category,
        baseUrl,
    });

    const formattedBrands = brandsQuery.rows.map((b) => ({
        ...b,
        logoUrl: formatMediaUrl(b.logoUrl, baseUrl),
        models: (b.models || []).map((m) => ({
            ...m,
            imageUrl: formatMediaUrl(m.imageUrl, baseUrl),
        })),
    }));

    return {
        serviceId: service.serviceId,
        serviceCode: service.serviceCode,
        serviceName: service.serviceName,
        serviceVehicleCategory: service.serviceVehicleCategory,
        vehicleCategory: category,
        deliveryModes,
        serviceOptions,
        brands: formattedBrands,
        existingPricing,
    };
};

export const getServicePricing = async ({ userId, serviceCenterId = null, serviceId, vehicleCategory = null, serviceOptionId = null, baseUrl = null }) => {
    let resolvedCenterId = serviceCenterId;
    if (!resolvedCenterId) {
        const center = await getMyServiceCenter(userId);
        if (!center) return [];
        resolvedCenterId = center.serviceCenterId;
    }

    const cat = vehicleCategory ? vehicleCategory.toUpperCase() : null;
    const c = catalog(cat || "BIKE");

    const result = await pool.query(
        `SELECT config.price_config_id::INTEGER AS "priceConfigId",
                config.service_id::INTEGER AS "serviceId",
                type.service_code AS "serviceCode",
                type.service_name AS "serviceName",
                config.service_option_id::INTEGER AS "serviceOptionId",
                option.service_option_code AS "serviceOptionCode",
                option.service_option_name AS "serviceOptionName",
                config.vehicle_category AS "vehicleCategory",
                config.tyre_type AS "tyreType",
                CASE
                    WHEN config.tyre_type = 'TUBELESS' THEN 'Tubeless Tyre'
                    WHEN config.tyre_type IN ('WITH_TUBE', 'TUBE') THEN 'Tube Tyre'
                    ELSE NULL
                END AS "tyreTypeName",
                config.default_price::FLOAT AS "defaultPrice",
                config.pick_n_drop_charge::FLOAT AS "pickNDropCharge",
                config.home_service_charge::FLOAT AS "homeServiceCharge",
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'modelId', model.${c.modelId},
                        'modelName', model.model_name,
                        'modelShortName', model.model_short_name,
                        'imageMediaId', COALESCE(model.image_media_code, model.image_media_id::text),
                        'imageUrl', model.image_url,
                        'companyId', company.${c.companyId},
                        'companyName', company.company_name,
                        'companyShortName', company.company_short_name,
                        'companyLogoMediaId', COALESCE(company.logo_media_code, company.logo_media_id::text),
                        'companyLogoUrl', company.logo_url,
                        'logoMediaId', COALESCE(company.logo_media_code, company.logo_media_id::text),
                        'logoUrl', company.logo_url,
                        'overridePrice', selected.override_price::FLOAT,
                        'effectivePrice', COALESCE(selected.override_price, config.default_price)::FLOAT
                    ) ORDER BY company.company_name, model.model_name)
                    FROM service_partner_price_models selected
                    JOIN ${c.modelTable} model ON model.${c.modelId}=selected.vehicle_model_id
                    JOIN ${c.companyTable} company ON company.${c.companyId}=model.${c.companyId}
                    WHERE selected.price_config_id=config.price_config_id
                ), '[]'::json) AS models
         FROM service_partner_price_configs config
         JOIN service_centers center ON center.service_center_id=config.service_center_id
         JOIN service_types type ON type.service_id=config.service_id
         LEFT JOIN service_options option ON option.service_option_id=config.service_option_id
         WHERE center.user_id=$1 AND center.service_center_id=$2 AND config.service_id=$3
           AND ($4::varchar IS NULL OR config.vehicle_category=$4)
           AND ($5::integer IS NULL OR config.service_option_id=$5)
           AND (option.service_option_code IS NULL OR option.service_option_code NOT IN ('PUNCTURE', 'RUNNING_REPAIR'))
         ORDER BY option.display_order NULLS FIRST, config.service_option_id NULLS FIRST, config.tyre_type NULLS FIRST`,
        [userId, resolvedCenterId, serviceId, cat, serviceOptionId]
    );

    return result.rows.map((row) => ({
        ...row,
        models: (row.models || []).map((m) => ({
            ...m,
            imageUrl: formatMediaUrl(m.imageUrl, baseUrl),
            companyLogoUrl: formatMediaUrl(m.companyLogoUrl, baseUrl),
            logoUrl: formatMediaUrl(m.logoUrl, baseUrl),
        })),
    }));
};

const saveSinglePriceItem = async (client, { serviceCenterId, service, item }) => {
    const {
        serviceOptionId = null,
        vehicleCategory,
        tyreType = null,
        defaultPrice,
        pickNDropCharge = null,
        homeServiceCharge = null,
        brandIds = [],
        models = [],
    } = item;

    const cat = vehicleCategory ? vehicleCategory.toUpperCase() : "BIKE";
    const c = catalog(cat);

    const requiresOption = ["BIKE_SERVICE", "CAR_SERVICE"].includes(service.serviceCode);
    const resolvedOptionId = requiresOption ? serviceOptionId : null;

    if (requiresOption) {
        if (!serviceOptionId) return "invalid_service_option";
        const option = await client.query(
            `SELECT 1 FROM service_options
             WHERE service_option_id=$1 AND service_id=$2
               AND is_enabled=TRUE AND is_globally_enabled=TRUE
               AND service_option_code NOT IN ('PUNCTURE', 'RUNNING_REPAIR')`,
            [serviceOptionId, service.serviceId]
        );
        if (!option.rowCount) return "invalid_service_option";
    }

    if (service.vehicleCategory !== "ANY" && service.vehicleCategory !== cat) {
        return "invalid_vehicle_category";
    }

    const normalizedTyre = normalizeTyreType(tyreType);
    if (service.serviceCode === "PUNCTURE") {
        if (!normalizedTyre) return "invalid_tyre_type";
    } else {
        if (normalizedTyre) return "invalid_tyre_type";
    }

    const config = await client.query(
        `INSERT INTO service_partner_price_configs (
            service_center_id, service_id, service_option_id, vehicle_category, tyre_type,
            default_price, pick_n_drop_charge, home_service_charge, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT (service_center_id, service_id, service_option_id, vehicle_category, tyre_type)
         DO UPDATE SET default_price=EXCLUDED.default_price,
                       pick_n_drop_charge=EXCLUDED.pick_n_drop_charge,
                       home_service_charge=EXCLUDED.home_service_charge,
                       updated_at=CURRENT_TIMESTAMP
         RETURNING price_config_id`,
        [serviceCenterId, service.serviceId, resolvedOptionId, cat, normalizedTyre, defaultPrice, pickNDropCharge, homeServiceCharge]
    );
    const configId = config.rows[0].price_config_id;

    if (service.serviceCode !== "PUNCTURE") {
        let finalModelRecords = [];

        if (Array.isArray(brandIds) && brandIds.length) {
            const brandModels = await client.query(
                `SELECT model.${c.modelId} AS "modelId"
                 FROM ${c.modelTable} model
                 WHERE model.${c.companyId}=ANY($1::int[]) AND model.is_enabled=TRUE AND model.vehicle_type=$2`,
                [brandIds, cat]
            );

            const overrideMap = new Map((models || []).map((m) => [m.modelId, m.overridePrice]));
            finalModelRecords = brandModels.rows.map((r) => ({
                model_id: r.modelId,
                override_price: overrideMap.has(r.modelId) ? overrideMap.get(r.modelId) : null,
            }));
        } else if (Array.isArray(models) && models.length) {
            const modelIds = models.map((m) => m.modelId);
            const validModels = await client.query(
                `SELECT ${c.modelId} FROM ${c.modelTable} WHERE ${c.modelId}=ANY($1::int[]) AND is_enabled=TRUE AND vehicle_type=$2`,
                [modelIds, cat]
            );
            if (validModels.rowCount !== modelIds.length) {
                return "invalid_models";
            }
            finalModelRecords = models.map((m) => ({
                model_id: m.modelId,
                override_price: m.overridePrice ?? null,
            }));
        }

        await client.query("DELETE FROM service_partner_price_models WHERE price_config_id=$1", [configId]);
        if (finalModelRecords.length) {
            await client.query(
                `INSERT INTO service_partner_price_models(price_config_id, vehicle_model_id, override_price)
                 SELECT $1, item.model_id, item.override_price
                 FROM jsonb_to_recordset($2::jsonb) AS item(model_id int, override_price numeric)`,
                [configId, JSON.stringify(finalModelRecords)]
            );
        }
    }

    return "saved";
};

export const saveServicePricing = async ({ userId, serviceCenterId = null, serviceId, pricingItems }) => {
    let resolvedCenterId = serviceCenterId;
    if (!resolvedCenterId) {
        const center = await getMyServiceCenter(userId);
        if (!center) return "center_or_service_not_found";
        resolvedCenterId = center.serviceCenterId;
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const service = await validCenterService(client, userId, resolvedCenterId, serviceId);
        if (!service) {
            await client.query("ROLLBACK");
            return "center_or_service_not_found";
        }

        for (const item of pricingItems) {
            const result = await saveSinglePriceItem(client, {
                serviceCenterId: resolvedCenterId,
                service,
                item,
            });
            if (result !== "saved") {
                await client.query("ROLLBACK");
                return result;
            }
        }

        await client.query("COMMIT");
        return "saved";
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};
