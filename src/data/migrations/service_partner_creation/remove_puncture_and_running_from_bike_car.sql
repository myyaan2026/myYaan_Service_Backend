-- Disable PUNCTURE and RUNNING_REPAIR options under BIKE_SERVICE and CAR_SERVICE
UPDATE service_options
SET is_enabled = FALSE, is_globally_enabled = FALSE
WHERE service_id IN (
    SELECT service_id FROM service_types WHERE service_code IN ('BIKE_SERVICE', 'CAR_SERVICE')
)
AND service_option_code IN ('PUNCTURE', 'RUNNING_REPAIR');

-- Also disable all options under RUNNING_REPAIR and PUNCTURE services themselves since they don't have sub-options
UPDATE service_options
SET is_enabled = FALSE, is_globally_enabled = FALSE
WHERE service_id IN (
    SELECT service_id FROM service_types WHERE service_code IN ('RUNNING_REPAIR', 'PUNCTURE')
);

-- Delete any existing price configs for PUNCTURE or RUNNING_REPAIR under BIKE_SERVICE or CAR_SERVICE
DELETE FROM service_partner_price_configs
WHERE service_id IN (
    SELECT service_id FROM service_types WHERE service_code IN ('BIKE_SERVICE', 'CAR_SERVICE')
)
AND service_option_id IN (
    SELECT service_option_id FROM service_options WHERE service_option_code IN ('PUNCTURE', 'RUNNING_REPAIR')
);
