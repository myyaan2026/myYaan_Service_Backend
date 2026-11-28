-- Track checklist items confirmed/completed by the service partner when finishing a service
ALTER TABLE service_bookings
    ADD COLUMN IF NOT EXISTS completed_checklist TEXT[] NOT NULL DEFAULT '{}';
