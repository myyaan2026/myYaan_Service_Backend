-- Add pickup/drop and location arrival tracking columns for HOME_SERVICE and PICK_N_DROP flows
ALTER TABLE service_bookings
    ADD COLUMN IF NOT EXISTS partner_reached_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS vehicle_picked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pickup_photos JSONB,
    ADD COLUMN IF NOT EXISTS service_work_completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS vehicle_dropped_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS drop_photos JSONB;
