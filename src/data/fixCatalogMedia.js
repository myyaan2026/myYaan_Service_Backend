import fs from "fs";
import pool from "../config/db.js";
import { uploadToStorage } from "../utils/supabaseStorage.js";

const TVS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-15 -130 325 320" width="325" height="320"><path fill="#253C80" d="M2.5 54.2188h28.6l2.2-8.5h-6.9l6.9-28.3H38l-.4 4.7h9.9l4-14.9H3.9l-3.9 14.9h10.3l2.1-4.8h5.1l-6.8 28.4H4.8zm75.4 0H59.4l-2.6-38.5H53l2.2-8.5h24.5l-2.2 8.5h-4.2l-.1 24.1 14.1-24.1h-4.7l2.7-8.5h22.1zM142 21.1187c0-4.7 1.5-8.9 3.4-13.2-8.3-1.5-17.3-2.1-25.5 0-4.6 1.2-9.4 4.1-12 8.2-3 4.6-2.3 10.5 1.4 14.4 1.9 1.9 4.2 3.2 6.6 4.3 1.9.9 5.2 2.3 5.7 4.5 1.4 5.6-7.6 6.1-11.1 5v-4.4h-9.4l-3.6 13.1c8.4 2.1 17.2 2.8 25.7.9 5.1-1.2 9.7-3.8 13.1-7.9 2.8-3.5 4.4-10 1.4-13.8-1.7-2.1-3.6-3.7-5.9-5-2.2-1.3-4.6-2.1-6.6-3.6-2.4-1.8-2.4-4.6.2-6.2 2-1.3 5.3-.7 7.5-.3l.4 3.9h8.7z"/><path d="M271 7.1188c-3.9-1.5-7.6-1.4-11.6-.4-3.9 1-6.7 3.2-9.8 5.6-3.1 2.4-6.4 4.8-10 6.4-3.7 1.6-7.9 3.3-11.9 1.7 2.9.1 5.6-.5 8.1-2.1 1.9-1.2 5.2-3.7 5.9-6h-3.3c2.4-2.6 5.4-4.6 8.7-5.8l-1.6-1.9c4.4-3 9.2-4.4 14.5-4.6 2.5-.1 5 .2 7.3.9 2.5.7 4.4 1.9 6.2 3.7zm-63.3 10.4999c-1.4 0-2.6.1-4 .5-1.3.4-2.5.9-3.8 1.4-2.4 1-4.7 2.3-7 3.5-1 .5-2.2 1.1-3.3 1.3-1.2.2-2.8.2-3.9-.3-1.2-.6-2.2-1.2-3.2-2.1-1-.9-2-1.8-3-2.5-1.1-.7-2.2-1.2-3.3-1.9.5 0 3.1-.1 2.4-1.2-.6-.9-2-1.3-3.1-1.5-2.5-.5-5-.5-7.5-.5 2.1-1.8 4.4-2.7 7.2-2.7 2.6 0 4.7 1.2 6.9 2.5 1.1.7 2.4 1.9 3.5 2.6 1.1.7 2.3 1.1 3.5 1.5 2.3.8 5.2.4 7.5-.4 1.9-.7 3.6-1.5 5.7-1.5 1.9-.3 3.7.2 5.4 1.3z" fill="#DC4226"/><path d="M188.1 37.7188c4.1-.2 7.5-4.2 9.8-7.2 2.5-3.2 4.2-8 8.1-9.8 5.8-2.6 11.9-.4 17.2 2.4 5 2.5 12 2.1 17-.1 5.5-2.4 9.7-6.5 14.4-10 4.4-3.3 10.1-5.6 16.9-3.8l3-3.6.6 5.9 10.6 10.7-2.1 2.5h-6.8v-1.7c-2-1.4-4.1-2.4-6.6-2.1-2.6.3-5.4 1.5-5 4.6.3 2.1 3.3 4 4.8 5.1 2.1 1.4 4.3 2.7 6.5 4.1 4.5 2.8 8.8 5.9 13 9.2 3.9 3.1 7.9 6.3 10.9 10.2l-9.2-1.8c1.7-1.2-.3-2.5-1.4-3.4-1.4-1.1-2.8-2-4.4-2.9-3.1-1.7-6.4-2.6-9.8-3.4-6.5-1.6-14.9-2.6-20.6 1.5-.2.1-.4.3-.6.4l-3.2-2.7c-10.3 3.5-21.8 2.6-31.3-2.6-3.9 2.7-8.4 3.3-12.9 3.8-4.3.5-8.8.2-13.2-.2-10.5 8.7-24.8 13.8-38.2 9.2l9-2.3v2c9.7 0 17.8-6.8 23.5-14z" fill="#DC4226"/></svg>`;

export async function fixCatalogMedia() {
    console.log("Starting vehicle catalog image corrections...");

    const updates = [
        // 1. TVS Company Logo
        {
            type: "COMPANY",
            table: "bike_companies",
            idCol: "bike_company_id",
            id: 3,
            name: "TVS Motor Company Logo",
            mediaCode: "med_bc_3",
            mimeType: "image/svg+xml",
            fileName: "tvs_motor_logo.svg",
            storagePath: "med_bc_3.svg",
            buffer: Buffer.from(TVS_SVG, "utf-8"),
        },
        // 2. Royal Enfield Bullet 500
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 154,
            name: "Royal Enfield Bullet 500",
            mediaCode: "med_bm_154",
            mimeType: "image/jpeg",
            fileName: "bullet_500.jpg",
            storagePath: "med_bm_154.jpg",
            buffer: fs.readFileSync("/tmp/bullet-500-right-side-view_600x400.jpg"),
        },
        // 3. Royal Enfield Classic 500
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 153,
            name: "Royal Enfield Classic 500",
            mediaCode: "med_bm_153",
            mimeType: "image/jpeg",
            fileName: "classic_500.jpg",
            storagePath: "med_bm_153.jpg",
            buffer: fs.readFileSync("/tmp/classic-500-right-side-view_600x400.jpg"),
        },
        // 4. Royal Enfield Thunderbird 350X
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 156,
            name: "Royal Enfield Thunderbird 350X",
            mediaCode: "med_bm_156",
            mimeType: "image/jpeg",
            fileName: "thunderbird_350x.jpg",
            storagePath: "med_bm_156.jpg",
            buffer: fs.readFileSync("/tmp/re_tb_350x.jpg"),
        },
        // 5. Royal Enfield Thunderbird 500X
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 158,
            name: "Royal Enfield Thunderbird 500X",
            mediaCode: "med_bm_158",
            mimeType: "image/jpeg",
            fileName: "thunderbird_500x.jpg",
            storagePath: "med_bm_158.jpg",
            buffer: fs.readFileSync("/tmp/thunderbird-500x-right-side-view_600x400.jpg"),
        },
        // 6. Aprilia Storm 125 (User: "aprila -> strong 125")
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 287,
            name: "Aprilia Storm 125",
            mediaCode: "med_bm_287",
            mimeType: "image/png",
            fileName: "aprilia_storm_125.png",
            storagePath: "med_bm_287.png",
            buffer: fs.readFileSync("/tmp/aprilia_storm_125.png"),
        },
        // 7. Hero HF 100
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 56,
            name: "Hero HF 100",
            mediaCode: "med_bm_56",
            mimeType: "image/jpeg",
            fileName: "hero_hf_100.jpg",
            storagePath: "med_bm_56.jpg",
            buffer: fs.readFileSync("/tmp/hero_hf_100_0.jpg"),
        },
        // 8. Hero Maestro Edge 125 (User: "Hero -> Metro Edge 125")
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 70,
            name: "Hero Maestro Edge 125",
            mediaCode: "med_bm_70",
            mimeType: "image/png",
            fileName: "hero_maestro_edge_125.png",
            storagePath: "med_bm_70.png",
            buffer: fs.readFileSync("/tmp/hero_maestro_edge_125.png"),
        },
        // 9. Hero Super Splendor
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 53,
            name: "Hero Super Splendor",
            mediaCode: "med_bm_53",
            mimeType: "image/png",
            fileName: "hero_super_splendor.png",
            storagePath: "med_bm_53.png",
            buffer: fs.readFileSync("/tmp/hero_super_splendor.png"),
        },
        // 10. Hero Super Splendor XTEC
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 54,
            name: "Hero Super Splendor XTEC",
            mediaCode: "med_bm_54",
            mimeType: "image/png",
            fileName: "hero_super_splendor_xtec.png",
            storagePath: "med_bm_54.png",
            buffer: fs.readFileSync("/tmp/hero_super_splendor.png"),
        },
        // 11. Harley-Davidson Heritage Classic (User: "Harley -> Heritag Classic")
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 241,
            name: "Harley-Davidson Heritage Classic",
            mediaCode: "med_bm_241",
            mimeType: "image/jpeg",
            fileName: "harley_heritage_classic.jpg",
            storagePath: "med_bm_241.jpg",
            buffer: fs.readFileSync("/tmp/hd_heritage_classic.jpg"),
        },
        // Extra studio cutouts:
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 293,
            name: "Vespa VXL 125",
            mediaCode: "med_bm_293",
            mimeType: "image/png",
            fileName: "vespa_vxl_125.png",
            storagePath: "med_bm_293.png",
            buffer: fs.readFileSync("/tmp/med_bm_293.png"),
        },
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 295,
            name: "Vespa VXL 150",
            mediaCode: "med_bm_295",
            mimeType: "image/png",
            fileName: "vespa_vxl_150.png",
            storagePath: "med_bm_295.png",
            buffer: fs.readFileSync("/tmp/med_bm_295.png"),
        },
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 46,
            name: "Yezdi Adventure",
            mediaCode: "med_bm_46",
            mimeType: "image/png",
            fileName: "yezdi_adventure.png",
            storagePath: "med_bm_46.png",
            buffer: fs.readFileSync("/tmp/med_bm_46.png"),
        },
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 318,
            name: "Revolt RV400",
            mediaCode: "med_bm_318",
            mimeType: "image/png",
            fileName: "revolt_rv400.png",
            storagePath: "med_bm_318.png",
            buffer: fs.readFileSync("/tmp/med_bm_318.png"),
        },
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 321,
            name: "Ultraviolette F77 Mach 2",
            mediaCode: "med_bm_321",
            mimeType: "image/png",
            fileName: "ultraviolette_f77.png",
            storagePath: "med_bm_321.png",
            buffer: fs.readFileSync("/tmp/med_bm_321.png"),
        },
        {
            type: "MODEL",
            table: "bike_models",
            idCol: "bike_model_id",
            id: 272,
            name: "Ducati Scrambler Nightshift",
            mediaCode: "med_bm_272",
            mimeType: "image/png",
            fileName: "ducati_scrambler_nightshift.png",
            storagePath: "med_bm_272.png",
            buffer: fs.readFileSync("/tmp/med_bm_272.png"),
        },
    ];

    for (const item of updates) {
        console.log(`Uploading ${item.name} (${item.mediaCode})...`);
        const uploadResult = await uploadToStorage({
            buffer: item.buffer,
            path: item.storagePath,
            mimeType: item.mimeType,
            bucket: "media",
        });

        // Upsert media_files record
        const mediaRes = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, storage_bucket, storage_path, storage_url, updated_at)
             VALUES ($1, $2, $3, $4, 'media', $5, $6, NOW())
             ON CONFLICT (media_code) DO UPDATE SET
                file_name = EXCLUDED.file_name,
                mime_type = EXCLUDED.mime_type,
                file_size = EXCLUDED.file_size,
                storage_bucket = EXCLUDED.storage_bucket,
                storage_path = EXCLUDED.storage_path,
                storage_url = EXCLUDED.storage_url,
                file_data = NULL,
                updated_at = NOW()
             RETURNING media_id`,
            [item.mediaCode, item.fileName, item.mimeType, item.buffer.length, item.storagePath, uploadResult.publicUrl]
        );

        const mediaId = mediaRes.rows[0].media_id;

        // Update company or model table
        if (item.type === "COMPANY") {
            await pool.query(
                `UPDATE ${item.table}
                 SET logo_media_id = $1, logo_media_code = $2, logo_url = $3, updated_at = NOW()
                 WHERE ${item.idCol} = $4`,
                [mediaId, item.mediaCode, `/api/media/${item.mediaCode}`, item.id]
            );
        } else {
            await pool.query(
                `UPDATE ${item.table}
                 SET image_media_id = $1, image_media_code = $2, image_url = $3, updated_at = NOW()
                 WHERE ${item.idCol} = $4`,
                [mediaId, item.mediaCode, `/api/media/${item.mediaCode}`, item.id]
            );
        }

        console.log(`  ✓ Successfully updated ${item.name} -> ${uploadResult.publicUrl}`);
    }

    console.log("All target vehicle models and logos updated successfully!");
    await pool.end();
}

if (process.argv[1]?.endsWith("fixCatalogMedia.js")) {
    fixCatalogMedia().catch(async (e) => {
        console.error("Failed:", e);
        await pool.end();
        process.exit(1);
    });
}

