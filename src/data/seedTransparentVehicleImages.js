import pool from "../config/db.js";
import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const BATCH_SIZE = 20;
const IN_DIR = "/tmp/nobg_batch_in";
const OUT_DIR = "/tmp/nobg_batch_out";

async function run() {
    console.log("=== Transparent Vehicle Background Removal Pipeline (Batched) ===");

    const countRes = await pool.query(
        `SELECT count(*)::int as count 
         FROM media_files 
         WHERE mime_type = 'image/jpeg' 
           AND (media_code LIKE 'med_cm_%' OR media_code LIKE 'med_bm_%')`
    );
    const totalToProcess = countRes.rows[0].count;
    console.log(`Total remaining JPEG vehicle models to convert: ${totalToProcess}`);

    if (totalToProcess === 0) {
        console.log("All vehicle models already have transparent backgrounds!");
        process.exit(0);
    }

    let processed = 0;

    while (true) {
        // Fetch next batch of 20
        const batchRes = await pool.query(
            `SELECT media_code, file_name, file_data 
             FROM media_files 
             WHERE mime_type = 'image/jpeg' 
               AND (media_code LIKE 'med_cm_%' OR media_code LIKE 'med_bm_%')
             ORDER BY media_code
             LIMIT $1`,
            [BATCH_SIZE]
        );

        const rows = batchRes.rows;
        if (!rows || rows.length === 0) {
            break;
        }

        // Clean batch directories
        fs.rmSync(IN_DIR, { recursive: true, force: true });
        fs.rmSync(OUT_DIR, { recursive: true, force: true });
        fs.mkdirSync(IN_DIR, { recursive: true });
        fs.mkdirSync(OUT_DIR, { recursive: true });

        // Save batch JPEGs to disk
        for (const row of rows) {
            fs.writeFileSync(path.join(IN_DIR, `${row.media_code}.jpg`), row.file_data);
        }

        // Process batch using ONNX model
        try {
            execSync(`python3 src/data/process_nobg.py --batch-dir ${IN_DIR} ${OUT_DIR}`, {
                stdio: "pipe",
            });
        } catch (err) {
            console.error("Error during Python batch processing:", err.message);
        }

        // Update database with transparent PNGs
        const generatedFiles = fs.readdirSync(OUT_DIR).filter(f => f.endsWith(".png"));
        for (const file of generatedFiles) {
            const mediaCode = path.basename(file, ".png");
            const pngBuf = fs.readFileSync(path.join(OUT_DIR, file));

            await pool.query(
                `UPDATE media_files 
                 SET file_data = $1, 
                     mime_type = 'image/png', 
                     file_size = $2, 
                     updated_at = NOW() 
                 WHERE media_code = $3`,
                [pngBuf, pngBuf.length, mediaCode]
            );
        }

        processed += generatedFiles.length;
        console.log(`[Batch Progress] Converted & updated ${processed}/${totalToProcess} vehicles to transparent PNG.`);

        // Clean up
        fs.rmSync(IN_DIR, { recursive: true, force: true });
        fs.rmSync(OUT_DIR, { recursive: true, force: true });
    }

    console.log(`=== Pipeline Complete! All ${processed} vehicle models are now transparent PNGs without background! ===`);
    process.exit(0);
}

run().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});

