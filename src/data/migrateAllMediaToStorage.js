import pool from "../config/db.js";
import { uploadToStorage } from "../utils/supabaseStorage.js";
import { getExtensionFromMime } from "../models/media/mediaModel.js";

const BATCH_SIZE = 15;

async function run() {
    console.log("=== Migrating All Media Files to Supabase File Storage (Chunked) ===");

    const preSizeRes = await pool.query(`
        SELECT count(*) as total,
               count(file_data) as with_data,
               pg_size_pretty(pg_total_relation_size('media_files')) as table_size
        FROM media_files
    `);
    console.log("Initial table stats:", preSizeRes.rows[0]);

    const totalToMigrate = Number(preSizeRes.rows[0].with_data);
    let migrated = 0;

    while (true) {
        // Fetch next 15 records that still have binary data in Postgres
        const batchRes = await pool.query(`
            SELECT media_id, media_code, file_name, mime_type, file_size, file_data
            FROM media_files
            WHERE file_data IS NOT NULL
            ORDER BY media_id
            LIMIT $1
        `, [BATCH_SIZE]);

        const rows = batchRes.rows;
        if (!rows || rows.length === 0) {
            break;
        }

        // Upload batch concurrently to Supabase File Storage
        await Promise.all(
            rows.map(async (row) => {
                const ext = getExtensionFromMime(row.mime_type, row.file_name);
                const storagePath = `${row.media_code}.${ext}`;

                // 1. Upload to Supabase Storage
                const { publicUrl } = await uploadToStorage({
                    buffer: row.file_data,
                    path: storagePath,
                    mimeType: row.mime_type,
                    bucket: "media",
                });

                // 2. Update record and clear file_data in Postgres
                await pool.query(
                    `UPDATE media_files 
                     SET storage_bucket = 'media', 
                         storage_path = $1, 
                         storage_url = $2, 
                         file_data = NULL,
                         updated_at = NOW() 
                     WHERE media_id = $3`,
                    [storagePath, publicUrl, row.media_id]
                );
            })
        );

        migrated += rows.length;
        console.log(`[Migration Progress] Uploaded & purged from DB: ${migrated}/${totalToMigrate} media files`);
    }

    console.log("All media files transferred to Supabase File Storage. Running VACUUM FULL media_files...");
    await pool.query("VACUUM FULL media_files");

    const postSizeRes = await pool.query(`
        SELECT count(*) as total,
               count(file_data) as with_data,
               pg_size_pretty(pg_total_relation_size('media_files')) as table_size
        FROM media_files
    `);
    console.log("Final table stats:", postSizeRes.rows[0]);
    console.log(`=== SUCCESS! Table size reduced from ${preSizeRes.rows[0].table_size} to ${postSizeRes.rows[0].table_size}! ===`);

    process.exit(0);
}

run().catch((err) => {
    console.error("Migration fatal error:", err);
    process.exit(1);
});

