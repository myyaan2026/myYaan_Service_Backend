-- is_enabled controls whether an item can be selected by a new partner.
-- is_globally_enabled disables it for every partner, including partners who
-- selected it before an administrator disabled the catalogue item.
ALTER TABLE service_types ADD COLUMN IF NOT EXISTS is_globally_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE service_sub_types ADD COLUMN IF NOT EXISTS is_globally_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE service_options ADD COLUMN IF NOT EXISTS is_globally_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS service_types_visible_idx ON service_types (is_globally_enabled, is_enabled);
CREATE INDEX IF NOT EXISTS service_sub_types_visible_idx ON service_sub_types (service_id, is_globally_enabled, is_enabled);
CREATE INDEX IF NOT EXISTS service_options_visible_idx ON service_options (service_id, is_globally_enabled, is_enabled);
