import pool from "../config/db.js";

const HEADERS = {
    "User-Agent": "MyYaanAutomotiveApp/1.0 (https://myyaan.com; automotive catalog tech@myyaan.com)",
    "Accept": "application/json",
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Normalizes trim names to find the base vehicle photo
function getBaseModelName(name) {
    return name
        .replace(/\s+(N\s*Line|Facelift|EV|Electric|Hybrid|Allspace|Sportback|L|Racer|XTEC|Max|Plus|Pro|Edition|Series|Classic|Standard|Rally|Stealth|Dark|Active)$/i, "")
        .replace(/\s+(100|110|125|150|160|180|200|220|250|300|350|400|500|650|4V|2V)$/i, "")
        .trim();
}

const photoCache = new Map();

async function searchWikipediaImage(searchQuery) {
    try {
        const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchQuery)}&gsrlimit=3&prop=pageimages&pithumbsize=600&format=json`;
        const res = await fetch(url, { headers: HEADERS });
        if (!res.ok) return null;
        const data = await res.json();
        const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99));

        for (const page of pages) {
            const src = page.thumbnail?.source;
            if (src && !src.endsWith(".svg") && !src.endsWith(".svg.png") && !src.toLowerCase().includes("logo")) {
                return src;
            }
        }
    } catch (err) {
        // ignore and fallback
    }
    return null;
}

async function searchWikimediaCommonsImage(searchQuery) {
    try {
        const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchQuery)}&gsrnamespace=6&prop=imageinfo&iiprop=url&iiurlwidth=600&format=json`;
        const res = await fetch(url, { headers: HEADERS });
        if (!res.ok) return null;
        const data = await res.json();
        const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99));

        for (const page of pages) {
            const info = page.imageinfo?.[0];
            const src = info?.thumburl || info?.url;
            if (src && !src.endsWith(".svg") && !src.endsWith(".svg.png") && !src.toLowerCase().includes("logo")) {
                return src;
            }
        }
    } catch (err) {
        // ignore and fallback
    }
    return null;
}

async function downloadImageBuffer(url) {
    try {
        const res = await fetch(url, {
            headers: {
                ...HEADERS,
                Accept: "image/jpeg,image/png,image/webp,image/*,*/*",
            },
        });
        if (!res.ok) return null;
        const mimeType = res.headers.get("content-type") || "image/jpeg";
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000) return null; // Ignore tiny broken responses
        return { buf, mimeType };
    } catch (err) {
        return null;
    }
}

async function findPhotoForVehicle(brandName, modelName, vehicleType) {
    const cacheKey = `${brandName.toLowerCase()}_${modelName.toLowerCase()}`;
    if (photoCache.has(cacheKey)) {
        return photoCache.get(cacheKey);
    }

    const baseModel = getBaseModelName(modelName);
    const baseCacheKey = `${brandName.toLowerCase()}_${baseModel.toLowerCase()}`;
    if (photoCache.has(baseCacheKey)) {
        return photoCache.get(baseCacheKey);
    }

    const isBike = vehicleType === "BIKE" || vehicleType === "ELECTRIC_BIKE";
    const typeKeyword = isBike ? "motorcycle" : "car";

    const queries = [
        `${brandName} ${modelName}`,
        `${brandName} ${modelName} ${typeKeyword}`,
        `${brandName} ${baseModel}`,
        `${brandName} ${baseModel} ${typeKeyword}`,
        `${modelName} ${typeKeyword}`,
    ];

    for (const q of queries) {
        // 1. Try Wikipedia
        let imgUrl = await searchWikipediaImage(q);
        if (!imgUrl) {
            await delay(120);
            // 2. Try Wikimedia Commons
            imgUrl = await searchWikimediaCommonsImage(q);
        }

        if (imgUrl) {
            await delay(120);
            const downloaded = await downloadImageBuffer(imgUrl);
            if (downloaded) {
                const result = {
                    url: imgUrl,
                    mimeType: downloaded.mimeType,
                    buffer: downloaded.buf,
                };
                photoCache.set(cacheKey, result);
                photoCache.set(baseCacheKey, result);
                return result;
            }
        }
        await delay(150);
    }

    return null;
}

export async function seedAllRealisticPhotos() {
    console.log("=== Starting Realistic Vehicle Photos Update ===");

    // 1. Car Models
    const carModels = (await pool.query(`
        SELECT cm.car_model_id, cm.model_name, cm.vehicle_type, cc.company_name, cc.company_short_name
        FROM car_models cm
        JOIN car_companies cc ON cc.car_company_id = cm.car_company_id
        ORDER BY cc.company_name, cm.model_name
    `)).rows;

    console.log(`Processing ${carModels.length} car models...`);
    let carSuccess = 0;
    for (let i = 0; i < carModels.length; i++) {
        const m = carModels[i];
        const mediaCode = `med_cm_${m.car_model_id}`;
        process.stdout.write(`[${i + 1}/${carModels.length}] Car: ${m.company_name} ${m.model_name}... `);

        const photo = await findPhotoForVehicle(m.company_name, m.model_name, m.vehicle_type || "CAR");
        if (photo) {
            const ext = photo.mimeType.includes("png") ? "png" : "jpg";
            const fileName = `${m.company_short_name.toLowerCase()}_${m.car_model_id}.${ext}`;
            await pool.query(`
                INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data, updated_at)
                VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
                ON CONFLICT (media_code) DO UPDATE SET
                    file_name = EXCLUDED.file_name,
                    mime_type = EXCLUDED.mime_type,
                    file_size = EXCLUDED.file_size,
                    file_data = EXCLUDED.file_data,
                    updated_at = CURRENT_TIMESTAMP
            `, [mediaCode, fileName, photo.mimeType, photo.buffer.length, photo.buffer]);

            await pool.query(`
                UPDATE car_models
                SET image_media_code = $1, image_url = $2
                WHERE car_model_id = $3
            `, [mediaCode, `/api/media/${mediaCode}`, m.car_model_id]);

            console.log(`✓ Real Photo (${photo.mimeType}, ${(photo.buffer.length / 1024).toFixed(1)} KB)`);
            carSuccess++;
        } else {
            console.log("⚠ No direct photo, keeping existing");
        }
        await delay(150);
    }

    // 2. Bike Models
    const bikeModels = (await pool.query(`
        SELECT bm.bike_model_id, bm.model_name, bm.vehicle_type, bc.company_name, bc.company_short_name
        FROM bike_models bm
        JOIN bike_companies bc ON bc.bike_company_id = bm.bike_company_id
        ORDER BY bc.company_name, bm.model_name
    `)).rows;

    console.log(`\nProcessing ${bikeModels.length} bike models...`);
    let bikeSuccess = 0;
    for (let i = 0; i < bikeModels.length; i++) {
        const m = bikeModels[i];
        const mediaCode = `med_bm_${m.bike_model_id}`;
        process.stdout.write(`[${i + 1}/${bikeModels.length}] Bike: ${m.company_name} ${m.model_name}... `);

        const photo = await findPhotoForVehicle(m.company_name, m.model_name, m.vehicle_type || "BIKE");
        if (photo) {
            const ext = photo.mimeType.includes("png") ? "png" : "jpg";
            const fileName = `${m.company_short_name.toLowerCase()}_${m.bike_model_id}.${ext}`;
            await pool.query(`
                INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data, updated_at)
                VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
                ON CONFLICT (media_code) DO UPDATE SET
                    file_name = EXCLUDED.file_name,
                    mime_type = EXCLUDED.mime_type,
                    file_size = EXCLUDED.file_size,
                    file_data = EXCLUDED.file_data,
                    updated_at = CURRENT_TIMESTAMP
            `, [mediaCode, fileName, photo.mimeType, photo.buffer.length, photo.buffer]);

            await pool.query(`
                UPDATE bike_models
                SET image_media_code = $1, image_url = $2
                WHERE bike_model_id = $3
            `, [mediaCode, `/api/media/${mediaCode}`, m.bike_model_id]);

            console.log(`✓ Real Photo (${photo.mimeType}, ${(photo.buffer.length / 1024).toFixed(1)} KB)`);
            bikeSuccess++;
        } else {
            console.log("⚠ No direct photo, keeping existing");
        }
        await delay(150);
    }

    console.log(`\n=== Realistic Vehicle Photos Seeding Complete! ===`);
    console.log(`Cars updated: ${carSuccess}/${carModels.length}`);
    console.log(`Bikes updated: ${bikeSuccess}/${bikeModels.length}`);
    await pool.end();
}

seedAllRealisticPhotos().catch(async (e) => {
    console.error("Fatal error seeding vehicle photos:", e);
    await pool.end();
    process.exit(1);
});

