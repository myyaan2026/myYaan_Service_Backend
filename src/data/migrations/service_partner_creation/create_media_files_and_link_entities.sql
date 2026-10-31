-- Migration: Centralized Media Storage System
-- Enhances existing media_files table with media_code and links user profiles,
-- service centers, vehicle companies, and models.

-- 1. Ensure media_files table and columns
CREATE TABLE IF NOT EXISTS media_files (
    media_id BIGSERIAL PRIMARY KEY,
    uuid_token UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size INTEGER NOT NULL,
    file_data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE media_files ADD COLUMN IF NOT EXISTS media_code VARCHAR(64);
ALTER TABLE media_files ADD COLUMN IF NOT EXISTS uuid_token UUID DEFAULT gen_random_uuid();
ALTER TABLE media_files ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL;

-- Backfill media_code from uuid_token
UPDATE media_files
SET media_code = 'med_' || replace(COALESCE(uuid_token, gen_random_uuid())::text, '-', '')
WHERE media_code IS NULL;

ALTER TABLE media_files ALTER COLUMN media_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS media_files_media_code_idx ON media_files(media_code);
CREATE INDEX IF NOT EXISTS media_files_uuid_token_idx ON media_files(uuid_token);
CREATE INDEX IF NOT EXISTS media_files_user_id_idx ON media_files(user_id);

-- 2. Enhance user_profiles with profile_pic_id and media code
ALTER TABLE user_profiles
    ADD COLUMN IF NOT EXISTS profile_pic_id BIGINT REFERENCES media_files(media_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS profile_pic_media_code VARCHAR(64);

-- 3. Enhance service_centers with service_center_pic_id and media code
ALTER TABLE service_centers
    ADD COLUMN IF NOT EXISTS service_center_pic_id BIGINT REFERENCES media_files(media_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS service_center_pic_media_code VARCHAR(64);

-- 4. Enhance vehicle catalog tables with media references
ALTER TABLE bike_companies
    ADD COLUMN IF NOT EXISTS logo_media_id BIGINT REFERENCES media_files(media_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS logo_media_code VARCHAR(64);

ALTER TABLE car_companies
    ADD COLUMN IF NOT EXISTS logo_media_id BIGINT REFERENCES media_files(media_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS logo_media_code VARCHAR(64);

ALTER TABLE bike_models
    ADD COLUMN IF NOT EXISTS image_media_id BIGINT REFERENCES media_files(media_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS image_media_code VARCHAR(64);

ALTER TABLE car_models
    ADD COLUMN IF NOT EXISTS image_media_id BIGINT REFERENCES media_files(media_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS image_media_code VARCHAR(64);

