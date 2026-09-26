-- Enhance service_center_services with updated_at timestamp
ALTER TABLE service_center_services ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Support 'TUBE', 'WITH_TUBE', and 'TUBELESS' tyre type values
ALTER TABLE service_center_vehicle_supports DROP CONSTRAINT IF EXISTS service_center_vehicle_supports_tyre_types_check;
ALTER TABLE service_center_vehicle_supports ADD CONSTRAINT service_center_vehicle_supports_tyre_types_check
    CHECK (tyre_types <@ ARRAY['TUBELESS', 'WITH_TUBE', 'TUBE']::TEXT[]);

-- Clean up invalid options accidentally seeded under RUNNING_REPAIR and PUNCTURE
-- Running Repair should only have RUNNING_REPAIR option
UPDATE service_options SET is_enabled = FALSE, is_globally_enabled = FALSE
WHERE service_id IN (SELECT service_id FROM service_types WHERE service_code = 'RUNNING_REPAIR')
  AND service_option_code != 'RUNNING_REPAIR';

-- Puncture should only have PUNCTURE option
UPDATE service_options SET is_enabled = FALSE, is_globally_enabled = FALSE
WHERE service_id IN (SELECT service_id FROM service_types WHERE service_code = 'PUNCTURE')
  AND service_option_code != 'PUNCTURE';

