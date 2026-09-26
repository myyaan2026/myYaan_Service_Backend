-- Records whether a partner supports Bike, Car, or both for an offered
-- service. Brand/model tables hold the selected brands and their full models.
CREATE TABLE IF NOT EXISTS service_center_vehicle_supports (
    service_center_id BIGINT NOT NULL,
    service_id INTEGER NOT NULL,
    vehicle_category VARCHAR(10) NOT NULL CHECK (vehicle_category IN ('BIKE', 'CAR')),
    tyre_types TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (service_center_id, service_id, vehicle_category),
    FOREIGN KEY (service_center_id, service_id)
        REFERENCES service_center_services(service_center_id, service_type_id) ON DELETE CASCADE,
    CHECK (tyre_types <@ ARRAY['TUBELESS', 'WITH_TUBE']::TEXT[])
);
