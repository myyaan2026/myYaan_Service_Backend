-- Add service delivery distance support to service_center_sub_services
-- For HOME_SERVICE and PICK_N_DROP, service centres configure the maximum coverage distance in km.
-- For WALK_IN, distance is not applicable and remains NULL.

ALTER TABLE service_center_sub_services
ADD COLUMN IF NOT EXISTS distance_km NUMERIC(6, 2) CHECK (distance_km IS NULL OR distance_km > 0);

ALTER TABLE service_center_sub_services
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Populate default 10.00 km for existing Home Service and Pick & Drop configurations
UPDATE service_center_sub_services scs
SET distance_km = 10.00
FROM service_sub_types sst
WHERE sst.sub_service_id = scs.sub_service_id
  AND sst.sub_service_code IN ('HOME_SERVICE', 'PICK_N_DROP')
  AND scs.distance_km IS NULL;

-- Ensure Walk-In service has distance_km as NULL
UPDATE service_center_sub_services scs
SET distance_km = NULL
FROM service_sub_types sst
WHERE sst.sub_service_id = scs.sub_service_id
  AND sst.sub_service_code = 'WALK_IN';
