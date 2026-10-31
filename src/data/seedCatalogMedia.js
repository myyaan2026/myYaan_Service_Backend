import pool from "../config/db.js";

// Helper to create an SVG buffer
const makeSvgBuffer = (svgContent) => Buffer.from(svgContent.trim(), "utf-8");

// Generate branded SVG badge for a vehicle company
const generateCompanySvg = (name, primaryColor = "#0f172a", accentColor = "#3b82f6") => {
    const initials = name
        .split(" ")
        .map(w => w[0])
        .filter(Boolean)
        .slice(0, 3)
        .join("")
        .toUpperCase();

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" width="300" height="120">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#f8fafc"/>
    </linearGradient>
    <linearGradient id="emblemGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${primaryColor}"/>
      <stop offset="100%" stop-color="${accentColor}"/>
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.08"/>
    </filter>
  </defs>
  <rect width="300" height="120" rx="16" fill="url(#bg)" stroke="#e2e8f0" stroke-width="2" filter="url(#shadow)"/>
  
  <!-- Emblem Circle -->
  <g transform="translate(24, 25)">
    <circle cx="35" cy="35" r="32" fill="url(#emblemGrad)"/>
    <circle cx="35" cy="35" r="28" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.4"/>
    <text x="35" y="43" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="20" font-weight="800" fill="#ffffff" text-anchor="middle" letter-spacing="1">${initials}</text>
  </g>
  
  <!-- Brand Name Typography -->
  <text x="108" y="58" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="22" font-weight="700" fill="#0f172a" letter-spacing="-0.5">${name}</text>
  <text x="108" y="78" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="600" fill="#64748b" letter-spacing="1.5">OFFICIAL PARTNER</text>
  
  <!-- Accent Line -->
  <rect x="108" y="86" width="40" height="3" rx="1.5" fill="${accentColor}"/>
</svg>`;
};

// Generate vehicle silhouette SVG for vehicle models
const generateVehicleModelSvg = (modelName, category = "BIKE", accent = "#0284c7") => {
    const isCar = category.toUpperCase().includes("CAR");
    const isElectric = category.toUpperCase().includes("ELECTRIC");

    const vehicleIcon = isCar
        ? `<path d="M40 70 L65 40 L175 40 L210 70 L250 72 C255 72 260 76 260 82 L260 92 C260 95 258 98 255 98 L245 98 C242 88 230 80 215 80 C200 80 188 88 185 98 L115 98 C112 88 100 80 85 80 C70 80 58 88 55 98 L35 98 C30 98 25 94 25 88 L25 78 C25 74 30 70 40 70 Z" fill="${accent}" opacity="0.9"/>
           <!-- Wheels -->
           <circle cx="85" cy="98" r="18" fill="#1e293b"/>
           <circle cx="85" cy="98" r="10" fill="#cbd5e1"/>
           <circle cx="215" cy="98" r="18" fill="#1e293b"/>
           <circle cx="215" cy="98" r="10" fill="#cbd5e1"/>
           <!-- Windows -->
           <path d="M72 45 L115 45 L115 67 L52 67 Z" fill="#ffffff" opacity="0.85"/>
           <path d="M123 45 L170 45 L202 67 L123 67 Z" fill="#ffffff" opacity="0.85"/>`
        : `<path d="M70 85 L95 45 L125 45 L145 65 L190 70 L220 85" stroke="${accent}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
           <path d="M105 45 L135 30 L150 30" stroke="#0f172a" stroke-width="5" stroke-linecap="round" fill="none"/>
           <path d="M95 45 L130 85 L180 85" stroke="${accent}" stroke-width="6" stroke-linecap="round" fill="none"/>
           <circle cx="65" cy="95" r="24" fill="none" stroke="#1e293b" stroke-width="8"/>
           <circle cx="65" cy="95" r="12" fill="#cbd5e1"/>
           <circle cx="205" cy="95" r="24" fill="none" stroke="#1e293b" stroke-width="8"/>
           <circle cx="205" cy="95" r="12" fill="#cbd5e1"/>`;

    const badge = isElectric
        ? `<g transform="translate(240, 20)">
            <rect width="65" height="24" rx="12" fill="#10b981"/>
            <text x="32" y="16" font-family="-apple-system, sans-serif" font-size="11" font-weight="700" fill="#ffffff" text-anchor="middle">EV</text>
           </g>`
        : "";

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">
  <defs>
    <linearGradient id="mBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#f1f5f9"/>
    </linearGradient>
  </defs>
  <rect width="320" height="180" rx="16" fill="url(#mBg)" stroke="#e2e8f0" stroke-width="1.5"/>
  ${badge}
  <!-- Vehicle Graphic -->
  <g transform="translate(20, 20)">
    ${vehicleIcon}
  </g>
  <!-- Model Caption -->
  <text x="20" y="160" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="700" fill="#334155">${modelName}</text>
</svg>`;
};

// Company color mapping
const COMPANY_COLORS = {
    HERO: { p: "#E31837", a: "#111827" },
    HONDA: { p: "#CC0000", a: "#4B5563" },
    TVS: { p: "#002C6C", a: "#D6222A" },
    BAJAJ: { p: "#003399", a: "#2563EB" },
    ROYAL_ENFIELD: { p: "#9B111E", a: "#D4AF37" },
    YAMAHA: { p: "#002B7F", a: "#E60012" },
    SUZUKI: { p: "#004085", a: "#E30613" },
    KTM: { p: "#FF6600", a: "#000000" },
    ATHER: { p: "#00D290", a: "#0F172A" },
    OLA_ELECTRIC: { p: "#00E575", a: "#1E293B" },
    MARUTI_SUZUKI: { p: "#0A2540", a: "#1E3A8A" },
    HYUNDAI: { p: "#002C6C", a: "#3B82F6" },
    TATA: { p: "#1E3A8A", a: "#0284C7" },
    MAHINDRA: { p: "#D32F2F", a: "#18181B" },
    TOYOTA: { p: "#EB0A1E", a: "#475569" },
    KIA: { p: "#05141F", a: "#E11D48" },
    SKODA: { p: "#4BA82E", a: "#0F172A" },
    VOLKSWAGEN: { p: "#001E50", a: "#0284C7" },
};

async function seedDirectCatalogMedia() {
    console.log("Seeding direct media for vehicle companies and models...");

    // 1. Seed Bike Companies
    const bikeCompanies = (await pool.query("SELECT bike_company_id, company_name, company_short_name FROM bike_companies")).rows;
    for (const comp of bikeCompanies) {
        const colors = COMPANY_COLORS[comp.company_short_name] || { p: "#0f172a", a: "#3b82f6" };
        const svg = generateCompanySvg(comp.company_name, colors.p, colors.a);
        const buf = makeSvgBuffer(svg);
        const mediaCode = `med_bc_${comp.bike_company_id}`;

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, 'image/svg+xml', $3, $4)
             ON CONFLICT (media_code) DO UPDATE SET file_data = EXCLUDED.file_data, updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${comp.company_short_name.toLowerCase()}_logo.svg`, buf.length, buf]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE bike_companies
             SET logo_media_id = $1, logo_media_code = $2, logo_url = $3
             WHERE bike_company_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, comp.bike_company_id]
        );
    }
    console.log(`✓ Seeded ${bikeCompanies.length} bike companies with direct media`);

    // 2. Seed Car Companies
    const carCompanies = (await pool.query("SELECT car_company_id, company_name, company_short_name FROM car_companies")).rows;
    for (const comp of carCompanies) {
        const colors = COMPANY_COLORS[comp.company_short_name] || { p: "#1e3a8a", a: "#2563eb" };
        const svg = generateCompanySvg(comp.company_name, colors.p, colors.a);
        const buf = makeSvgBuffer(svg);
        const mediaCode = `med_cc_${comp.car_company_id}`;

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, 'image/svg+xml', $3, $4)
             ON CONFLICT (media_code) DO UPDATE SET file_data = EXCLUDED.file_data, updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${comp.company_short_name.toLowerCase()}_logo.svg`, buf.length, buf]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE car_companies
             SET logo_media_id = $1, logo_media_code = $2, logo_url = $3
             WHERE car_company_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, comp.car_company_id]
        );
    }
    console.log(`✓ Seeded ${carCompanies.length} car companies with direct media`);

    // 3. Seed Bike Models
    const bikeModels = (await pool.query("SELECT bike_model_id, model_name, vehicle_type FROM bike_models")).rows;
    for (const model of bikeModels) {
        const svg = generateVehicleModelSvg(model.model_name, model.vehicle_type, "#0284c7");
        const buf = makeSvgBuffer(svg);
        const mediaCode = `med_bm_${model.bike_model_id}`;

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, 'image/svg+xml', $3, $4)
             ON CONFLICT (media_code) DO UPDATE SET file_data = EXCLUDED.file_data, updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${model.bike_model_id}_model.svg`, buf.length, buf]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE bike_models
             SET image_media_id = $1, image_media_code = $2, image_url = $3
             WHERE bike_model_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, model.bike_model_id]
        );
    }
    console.log(`✓ Seeded ${bikeModels.length} bike models with direct media`);

    // 4. Seed Car Models
    const carModels = (await pool.query("SELECT car_model_id, model_name, vehicle_type FROM car_models")).rows;
    for (const model of carModels) {
        const svg = generateVehicleModelSvg(model.model_name, model.vehicle_type, "#4f46e5");
        const buf = makeSvgBuffer(svg);
        const mediaCode = `med_cm_${model.car_model_id}`;

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, 'image/svg+xml', $3, $4)
             ON CONFLICT (media_code) DO UPDATE SET file_data = EXCLUDED.file_data, updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${model.car_model_id}_model.svg`, buf.length, buf]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE car_models
             SET image_media_id = $1, image_media_code = $2, image_url = $3
             WHERE car_model_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, model.car_model_id]
        );
    }
    console.log(`✓ Seeded ${carModels.length} car models with direct media`);

    console.log("All catalog media seeded successfully!");
    await pool.end();
}

seedDirectCatalogMedia().catch(async (e) => {
    console.error("Seeding failed:", e);
    await pool.end();
    process.exit(1);
});
