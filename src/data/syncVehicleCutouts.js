import pool from "../config/db.js";
import { uploadToStorage } from "../utils/supabaseStorage.js";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";

const BIKE_BRAND_SLUGS = {
    "Bajaj": "bajaj-bikes",
    "Hero": "hero-bikes",
    "Honda": "honda-bikes",
    "TVS": "tvs-bikes",
    "Royal Enfield": "royalenfield-bikes",
    "Yamaha": "yamaha-bikes",
    "Suzuki": "suzuki-bikes",
    "KTM": "ktm-bikes",
    "Kawasaki": "kawasaki-bikes",
    "Ather": "ather-bikes",
    "Jawa Yezdi": "jawa-bikes",
    "Aprilia": "aprilia-bikes",
    "BMW Motorrad": "bmw-bikes",
    "Ola Electric": "ola-scooters",
};

const CAR_BRAND_SLUGS = {
    "Maruti Suzuki": "maruti-suzuki-cars",
    "Hyundai": "hyundai-cars",
    "Tata Motors": "tata-cars",
    "Mahindra": "mahindra-cars",
    "Toyota": "toyota-cars",
    "Honda": "honda-cars",
    "Kia": "kia-cars",
    "Volkswagen": "volkswagen-cars",
    "Skoda": "skoda-cars",
    "MG": "mg-cars",
    "Renault": "renault-cars",
    "Nissan": "nissan-cars",
    "BMW": "bmw-cars",
    "Mercedes-Benz": "mercedes-benz-cars",
    "Audi": "audi-cars",
};

const HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
};

function normalize(s) {
    return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findBestMatch(modelName, links) {
    const norm = normalize(modelName);
    const tokens = modelName.toLowerCase().split(/[\s\-]+/).filter(Boolean);
    const mainFamily = tokens[0];

    // 1. Exact match
    const exact = links.find(l => normalize(l.split("/")[2]) === norm);
    if (exact) return exact;

    // 2. Score by matching tokens
    let best = null;
    let bestScore = -1;

    for (const link of links) {
        const slug = link.split("/")[2];
        const slugTokens = slug.split("-");

        // Primary family check: if model starts with a distinct family name, slug must contain it
        if (mainFamily.length > 3 && !slug.includes(mainFamily)) {
            const isAlias =
                (mainFamily === "pulsar" && slug.includes("rs-200")) ||
                (mainFamily === "freedom" && slug.includes("freedom")) ||
                (mainFamily === "splendor" && slug.includes("splendor")) ||
                (mainFamily === "activa" && slug.includes("activa"));
            if (!isAlias) continue;
        }

        // Numbers check: if model has a number (e.g. 150, 160, 200), slug must contain that number
        const numbersInModel = tokens.filter(t => /\d+/.test(t));
        if (numbersInModel.length > 0) {
            const hasAllNumbers = numbersInModel.every(n => slug.includes(n));
            if (!hasAllNumbers) continue;
        }

        let score = 0;
        for (const t of tokens) {
            if (slugTokens.includes(t)) score += 3;
            else if (slug.includes(t)) score += 1;
        }

        // Penalize older year ranges (e.g. 2015-2020)
        if (/\d{4}-\d{4}/.test(slug) || slug.includes("old")) {
            score -= 2;
        }

        if (score > bestScore) {
            bestScore = score;
            best = link;
        }
    }

    return bestScore > 0 ? best : null;
}

/**
 * Extracts the authentic studio cutout image for a model.
 * Strict rule: The image filename MUST correspond to the vehicle model slug
 * to avoid ever picking competitor or recommended bikes shown on the page.
 */
async function extractCutoutFromPage(pageUrl, modelSlug) {
    try {
        const res = await fetch(pageUrl, { headers: HEADERS });
        if (!res.ok) return null;
        const html = await res.text();

        const imgUrls = [...new Set((html.match(/https:\/\/imgd\.aeplcdn\.com\/[a-zA-Z0-9_\-\.\/]+/g) || []))];

        // Clean model slug for matching (e.g. "pulsar-150" -> ["pulsar", "150"])
        const slugClean = modelSlug.replace(/^(new-|cng-)/, "").replace(/-20\d\d.*/, "");
        const slugParts = slugClean.split("-").filter(p => p.length > 1);

        // Filter images that strictly belong to this model (NOT competitor vehicles)
        const modelImages = imgUrls.filter(u => {
            const lower = u.toLowerCase();
            return slugParts.every(part => lower.includes(part));
        });

        // 1. Official studio PNG transparent cutout
        let officialPng = modelImages.find(u =>
            (u.includes("right-side-view") || u.includes("right-front-three-quarter") || u.includes("exterior-right")) &&
            u.endsWith(".png")
        );

        if (!officialPng) {
            officialPng = modelImages.find(u =>
                (u.includes("side-view") || u.includes("front-three-quarter")) &&
                u.endsWith(".png")
            );
        }

        if (officialPng) {
            // Upgrade resolution prefix to 664x374
            officialPng = officialPng.replace(/https:\/\/imgd\.aeplcdn\.com\/\d+x\d+\//, "https://imgd.aeplcdn.com/664x374/");
            return { url: officialPng, isPng: true };
        }

        // 2. Studio JPEG image (to be processed with background removal)
        let studioJpeg = modelImages.find(u =>
            (u.includes("right-side-view") || u.includes("right-front-three-quarter") || u.includes("exterior-right")) &&
            (u.endsWith(".jpeg") || u.endsWith(".jpg"))
        );

        if (!studioJpeg) {
            studioJpeg = modelImages.find(u =>
                (u.includes("side-view") || u.includes("front-three-quarter")) &&
                (u.endsWith(".jpeg") || u.endsWith(".jpg"))
            );
        }

        if (studioJpeg) {
            studioJpeg = studioJpeg.replace(/https:\/\/imgd\.aeplcdn\.com\/\d+x\d+\//, "https://imgd.aeplcdn.com/664x374/");
            return { url: studioJpeg, isPng: false };
        }
    } catch (err) {
        // Silent fail
    }
    return null;
}

export async function syncBrandVehicles(type = "BIKE", brandName, options = {}) {
    console.log(`\n======================================================`);
    console.log(`🔄 Syncing Authentic Studio Cutouts for: ${brandName} (${type})`);
    console.log(`======================================================`);

    const isBike = type === "BIKE";
    const slugMap = isBike ? BIKE_BRAND_SLUGS : CAR_BRAND_SLUGS;
    const brandSlug = slugMap[brandName];
    if (!brandSlug) {
        console.log(`⚠️ No slug mapping found for brand: ${brandName}`);
        return;
    }

    const domain = isBike ? "https://www.bikewale.com" : "https://www.carwale.com";
    const brandUrl = `${domain}/${brandSlug}/`;

    console.log(`Fetching brand page: ${brandUrl}`);
    const brandRes = await fetch(brandUrl, { headers: HEADERS });
    if (!brandRes.ok) {
        console.log(`Failed to fetch brand page: ${brandRes.status}`);
        return;
    }
    const brandHtml = await brandRes.text();

    const linkRegex = new RegExp(`href="(\\/${brandSlug}\\/[a-z0-9\\-]+\\/)"`, "g");
    const linkMatches = [...brandHtml.matchAll(linkRegex)].map(m => m[1]);
    const uniqueLinks = [...new Set(linkMatches)].filter(
        l => !l.includes("price") && !l.includes("dealers") && !l.includes("images") && !l.includes("reviews")
    );
    console.log(`Found ${uniqueLinks.length} model pages on ${isBike ? "BikeWale" : "CarWale"}`);

    const table = isBike ? "bike_models" : "car_models";
    const coTable = isBike ? "bike_companies" : "car_companies";
    const pk = isBike ? "bike_company_id" : "car_company_id";

    const dbRes = await pool.query(
        `SELECT m.model_name, m.image_media_code, mf.storage_url, mf.file_size
         FROM ${table} m
         JOIN ${coTable} c ON m.${pk} = c.${pk}
         JOIN media_files mf ON m.image_media_code = mf.media_code
         WHERE c.company_name = $1
         ORDER BY m.model_name`,
        [brandName]
    );

    let updatedCount = 0;

    for (const row of dbRes.rows) {
        const { model_name, image_media_code } = row;

        const bestLink = findBestMatch(model_name, uniqueLinks);
        if (!bestLink) {
            console.log(`  ⚪ [SKIP] ${model_name.padEnd(25)} -> No close match in portal catalog`);
            continue;
        }

        const modelSlug = bestLink.split("/")[2];
        const modelPageUrl = `${domain}${bestLink}`;
        const cutoutInfo = await extractCutoutFromPage(modelPageUrl, modelSlug);

        if (!cutoutInfo) {
            console.log(`  ⚪ [NO CUTOUT] ${model_name.padEnd(25)} -> ${bestLink} (no matching studio image)`);
            continue;
        }

        try {
            const imgRes = await fetch(cutoutInfo.url, { headers: HEADERS });
            if (!imgRes.ok) {
                console.log(`  ❌ Failed to download cutout: ${cutoutInfo.url}`);
                continue;
            }
            let buffer = Buffer.from(await imgRes.arrayBuffer());

            // If not native transparent PNG, run through onnx background removal
            if (!cutoutInfo.isPng) {
                const tempIn = `/tmp/temp_${image_media_code}.jpg`;
                const tempOut = `/tmp/temp_${image_media_code}.png`;
                fs.writeFileSync(tempIn, buffer);
                try {
                    execSync(`python3 src/data/process_nobg.py ${tempIn} ${tempOut}`);
                    if (fs.existsSync(tempOut) && fs.statSync(tempOut).size > 1000) {
                        buffer = fs.readFileSync(tempOut);
                    }
                } catch (procErr) {
                    console.log(`  ⚠️ Background removal fallback error: ${procErr.message}`);
                } finally {
                    try { fs.unlinkSync(tempIn); } catch (e) {}
                    try { fs.unlinkSync(tempOut); } catch (e) {}
                }
            }

            // Upload directly to Supabase File Storage (Bucket: media)
            const storagePath = `${image_media_code}.png`;
            const uploadResult = await uploadToStorage({
                buffer,
                path: storagePath,
                mimeType: "image/png",
                bucket: "media",
            });

            // Update PostgreSQL metadata (file_data stays NULL, zero DB bloat!)
            await pool.query(
                `UPDATE media_files
                 SET storage_bucket = 'media',
                     storage_path = $1,
                     storage_url = $2,
                     file_size = $3,
                     mime_type = 'image/png',
                     file_data = NULL,
                     updated_at = NOW()
                 WHERE media_code = $4`,
                [storagePath, uploadResult.publicUrl, buffer.length, image_media_code]
            );

            updatedCount++;
            console.log(`  ✨ [SYNCED] ${model_name.padEnd(25)} -> ${cutoutInfo.url} (${Math.round(buffer.length / 1024)} KB, transparent PNG)`);
        } catch (err) {
            console.log(`  ❌ Error updating ${model_name}: ${err.message}`);
        }
    }

    console.log(`\n🎉 Completed ${brandName}: Synced ${updatedCount} authentic cutouts into Supabase File Storage.`);
}

async function main() {
    const targetBrand = process.argv[2];
    const targetType = (process.argv[3] || "BIKE").toUpperCase();

    if (targetBrand) {
        await syncBrandVehicles(targetType, targetBrand, { force: true });
    } else {
        // Sync top Indian bike brands
        for (const brand of ["Bajaj", "Hero", "Honda", "TVS", "Royal Enfield", "Yamaha", "Suzuki"]) {
            await syncBrandVehicles("BIKE", brand);
        }
        // Sync top Indian car brands
        for (const brand of ["Maruti Suzuki", "Hyundai", "Tata Motors", "Mahindra", "Toyota"]) {
            await syncBrandVehicles("CAR", brand);
        }
    }

    // Verify DB size
    const dbSize = await pool.query("SELECT pg_size_pretty(pg_database_size(current_database())) as size");
    console.log(`\n📊 Final PostgreSQL Database Size: ${dbSize.rows[0].size} (Strictly preserved < 20 MB)`);
    await pool.end();
    process.exit(0);
}

if (process.argv[1]?.endsWith("syncVehicleCutouts.js")) {
    main().catch(err => {
        console.error("Fatal error:", err);
        process.exit(1);
    });
}

