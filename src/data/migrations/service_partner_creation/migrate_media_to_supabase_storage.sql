-- Migration: Add Supabase Storage columns and drop NOT NULL constraint on file_data
ALTER TABLE media_files ADD COLUMN IF NOT EXISTS storage_bucket VARCHAR(100) DEFAULT 'media';
ALTER TABLE media_files ADD COLUMN IF NOT EXISTS storage_path VARCHAR(255);
ALTER TABLE media_files ADD COLUMN IF NOT EXISTS storage_url TEXT;

ALTER TABLE media_files ALTER COLUMN file_data DROP NOT NULL;

