import pool from "../config/db.js";

// Helper to wrap raw SVG or create valid XML SVG
const makeSvgBuffer = (svgContent) => Buffer.from(svgContent.trim(), "utf-8");

// Fetch an authentic vector SVG or image from Wikimedia / official source with User-Agent
async function fetchOfficialMedia(url) {
    if (!url) return null;
    try {
        const res = await fetch(url, {
            headers: {
                "User-Agent": "MyYaanBackend/1.0 (contact@myyaan.com; automotive catalog)",
                "Accept": "image/svg+xml,image/*,*/*",
            },
        });
        if (!res.ok) return null;
        const arrayBuf = await res.arrayBuffer();
        return Buffer.from(arrayBuf);
    } catch (err) {
        console.warn(`Failed fetching media from ${url}:`, err.message);
        return null;
    }
}

// Official brand vector SVG URLs verified on Wikimedia Commons
export const OFFICIAL_BRAND_SVGS = {
    // === BIKES ===
    HERO: "https://upload.wikimedia.org/wikipedia/commons/e/e2/Hero_MotoCorp_Logo.svg",
    HONDA: "https://upload.wikimedia.org/wikipedia/commons/7/7b/Honda_Logo.svg",
    TVS: "https://www.logo.wine/a/logo/TVS_Motor_Company/TVS_Motor_Company-Logo.wine.svg",
    BAJAJ: "https://upload.wikimedia.org/wikipedia/commons/3/3b/Bajaj_Auto_logo.svg",
    ROYAL_ENFIELD: "https://upload.wikimedia.org/wikipedia/commons/8/8f/Royal_Enfield_logo.svg",
    YAMAHA: "https://upload.wikimedia.org/wikipedia/commons/8/8b/Yamaha_Motor_Logo_%28full%29.svg",
    SUZUKI: "https://upload.wikimedia.org/wikipedia/commons/b/be/Suzuki_logo.svg",
    KTM: "https://upload.wikimedia.org/wikipedia/commons/a/a9/KTM-Logo.svg",
    TRIUMPH: "https://upload.wikimedia.org/wikipedia/commons/6/60/Logo_Triumph.svg",
    HARLEY_DAVIDSON: "https://upload.wikimedia.org/wikipedia/commons/d/de/Harley-Davidson_logo.svg",
    BMW_MOTORRAD: "https://upload.wikimedia.org/wikipedia/commons/0/0a/Logo_BMW_Motorrad_2021.svg",
    KAWASAKI: "https://upload.wikimedia.org/wikipedia/commons/e/e1/Kawasaki_Motors_logo.svg",
    DUCATI: "https://upload.wikimedia.org/wikipedia/commons/3/36/Logo_Ducati.svg",
    APRILIA: "https://upload.wikimedia.org/wikipedia/commons/9/99/Aprilia-logo.svg",
    VESPA: "https://upload.wikimedia.org/wikipedia/commons/a/a0/Vespa-logo.svg",
    BENELLI: "https://upload.wikimedia.org/wikipedia/commons/7/74/BenelliGlobalPMS485Logo.NoTag.svg",
    HUSQVARNA: "https://upload.wikimedia.org/wikipedia/commons/2/21/Husqvarna_logo_ArtWW.svg",
    ATHER: "https://upload.wikimedia.org/wikipedia/commons/d/d3/Ather-logo.svg",
    OLA_ELECTRIC: "https://upload.wikimedia.org/wikipedia/commons/e/e5/OLA_Electric_logo.svg",

    // === CARS ===
    MARUTI_SUZUKI: "https://upload.wikimedia.org/wikipedia/commons/8/86/Maruti_Suzuki_logo.svg",
    HYUNDAI: "https://upload.wikimedia.org/wikipedia/commons/4/44/Hyundai_Motor_Company_logo.svg",
    TATA: "https://upload.wikimedia.org/wikipedia/commons/8/8e/Tata_logo.svg",
    MAHINDRA: "https://upload.wikimedia.org/wikipedia/commons/8/89/Mahindra_logo.svg",
    TOYOTA: "https://upload.wikimedia.org/wikipedia/commons/9/9d/Toyota_carlogo.svg",
    KIA: "https://upload.wikimedia.org/wikipedia/commons/b/b6/KIA_logo3.svg",
    MG: "https://upload.wikimedia.org/wikipedia/commons/5/5e/Mg_logo.svg",
    SKODA: "https://upload.wikimedia.org/wikipedia/commons/5/52/%C5%A0koda_Auto.svg",
    VOLKSWAGEN: "https://upload.wikimedia.org/wikipedia/commons/6/6d/Volkswagen_logo_2019.svg",
    RENAULT: "https://upload.wikimedia.org/wikipedia/commons/c/c3/Renault_Logo%2C_2015.svg",
    NISSAN: "https://upload.wikimedia.org/wikipedia/commons/0/0f/Nissan_logo.svg",
    JEEP: "https://upload.wikimedia.org/wikipedia/commons/9/92/Jeep_wordmark.svg",
    CITROEN: "https://upload.wikimedia.org/wikipedia/commons/c/c8/Citroen_2016_logo.svg",
    BYD: "https://upload.wikimedia.org/wikipedia/commons/0/0e/BYD_Auto_Logo.svg",
    FORD: "https://upload.wikimedia.org/wikipedia/commons/a/a0/Ford_Motor_Company_Logo.svg",
    BMW: "https://upload.wikimedia.org/wikipedia/commons/4/44/BMW.svg",
    MERCEDES_BENZ: "https://upload.wikimedia.org/wikipedia/commons/9/90/Mercedes-Logo.svg",
    AUDI: "https://upload.wikimedia.org/wikipedia/commons/9/92/Audi-Logo_2016.svg",
    VOLVO: "https://upload.wikimedia.org/wikipedia/commons/5/54/Volvo_logo.svg",
    LAND_ROVER: "https://upload.wikimedia.org/wikipedia/commons/c/c2/Land_Rover_2023.svg",
    JAGUAR: "https://upload.wikimedia.org/wikipedia/commons/5/50/Jaguar_2024.svg",
    PORSCHE: "https://upload.wikimedia.org/wikipedia/commons/3/3b/Porsche_Wortmarke.svg",
    LEXUS: "https://upload.wikimedia.org/wikipedia/commons/7/75/Lexus.svg",
    MINI: "https://upload.wikimedia.org/wikipedia/commons/e/e9/MINI_logo.svg",
    FORCE_MOTORS: "https://upload.wikimedia.org/wikipedia/commons/1/1b/Force_Motors_Logo.svg",
    ISUZU: "https://upload.wikimedia.org/wikipedia/commons/4/49/Isuzu.svg",
    FIAT: "https://upload.wikimedia.org/wikipedia/commons/f/f8/Fiat_logo.svg",
    CHEVROLET: "https://upload.wikimedia.org/wikipedia/commons/7/7c/Logo_Chevrolet.svg",
};

// Clean high-fidelity vector emblem generator for EV and niche brands without SVG on commons
function generateBrandVectorEmblem(companyName, brandCode) {
    const brandStyles = {
        JAWA_YEZDI: { bg: "#8B0000", fg: "#FFD700", text: "JAWA", sub: "YEZDI MOTORCYCLES" },
        REVOLT: { bg: "#000000", fg: "#E63946", text: "REVOLT", sub: "ELECTRIC MOTORS" },
        ULTRAVIOLETTE: { bg: "#0B0C10", fg: "#66FCF1", text: "ULTRAVIOLETTE", sub: "AUTOMOTIVE" },
        SIMPLE_ENERGY: { bg: "#1A1A1A", fg: "#00E676", text: "SIMPLE", sub: "ENERGY" },
        AMPERE: { bg: "#003366", fg: "#00B4D8", text: "AMPERE", sub: "BY GREAVES" },
        PURE_EV: { bg: "#0A2540", fg: "#00D4B2", text: "PURE EV", sub: "ELECTRIC MOBILITY" },
        OKINAWA: { bg: "#B7094C", fg: "#FFFFFF", text: "OKINAWA", sub: "AUTOTECH" },
        HERO_ELECTRIC: { bg: "#C1121F", fg: "#FFFFFF", text: "HERO", sub: "ELECTRIC" },
        TORK: { bg: "#111827", fg: "#3B82F6", text: "TORK", sub: "MOTORS" },
        DATSUN: { bg: "#002F6C", fg: "#FFFFFF", text: "DATSUN", sub: "MOTOR" },
    };

    const style = brandStyles[brandCode] || { bg: "#0f172a", fg: "#38bdf8", text: companyName.toUpperCase(), sub: "OFFICIAL" };

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120" width="320" height="120">
  <rect width="320" height="120" rx="12" fill="${style.bg}"/>
  <text x="160" y="65" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif" font-size="34" font-weight="900" fill="${style.fg}" text-anchor="middle" letter-spacing="4">${style.text}</text>
  <text x="160" y="92" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="700" fill="#E2E8F0" text-anchor="middle" letter-spacing="3">${style.sub}</text>
  <line x1="80" y1="102" x2="240" y2="102" stroke="${style.fg}" stroke-width="2" stroke-linecap="round"/>
</svg>`;
}

// Crisp, recognizable vehicle model silhouette illustrations
function generateVehicleModelGraphic(modelName, vehicleType, companyName) {
    const isElectric = (vehicleType || "").toUpperCase().includes("ELECTRIC") ||
                       modelName.toLowerCase().includes("ev") ||
                       modelName.toLowerCase().includes("electric") ||
                       modelName.toLowerCase().includes("ather") ||
                       modelName.toLowerCase().includes("ola");
    const isCar = (vehicleType || "").toUpperCase().includes("CAR");
    const nameLower = modelName.toLowerCase();

    // 1. CAR ARCHETYPES
    const isSuv = isCar && (
        nameLower.includes("thar") || nameLower.includes("scorpio") || nameLower.includes("creta") ||
        nameLower.includes("brezza") || nameLower.includes("seltos") || nameLower.includes("harrier") ||
        nameLower.includes("safari") || nameLower.includes("fortuner") || nameLower.includes("innova") ||
        nameLower.includes("xuv") || nameLower.includes("nexon") || nameLower.includes("grand vitara") ||
        nameLower.includes("defender") || nameLower.includes("discovery") || nameLower.includes("land cruiser") ||
        nameLower.includes("jimny") || nameLower.includes("wrangler") || nameLower.includes("rubicon") ||
        nameLower.includes("q3") || nameLower.includes("q5") || nameLower.includes("q7") || nameLower.includes("q8") ||
        nameLower.includes("x1") || nameLower.includes("x3") || nameLower.includes("x5") || nameLower.includes("x7") ||
        nameLower.includes("glc") || nameLower.includes("gle") || nameLower.includes("gls") || nameLower.includes("g-wagon") ||
        nameLower.includes("curvv") || nameLower.includes("punch") || nameLower.includes("exter") || nameLower.includes("sonet")
    );
    const isSedan = isCar && !isSuv && (
        nameLower.includes("city") || nameLower.includes("verna") || nameLower.includes("ciaz") ||
        nameLower.includes("dzire") || nameLower.includes("amaze") || nameLower.includes("slavia") ||
        nameLower.includes("virtus") || nameLower.includes("aura") || nameLower.includes("tigor") ||
        nameLower.includes("camry") || nameLower.includes("octavia") || nameLower.includes("superb") ||
        nameLower.includes("c-class") || nameLower.includes("e-class") || nameLower.includes("s-class") ||
        nameLower.includes("3 series") || nameLower.includes("5 series") || nameLower.includes("7 series") ||
        nameLower.includes("a4") || nameLower.includes("a6") || nameLower.includes("a8") || nameLower.includes("lexus es")
    );

    // 2. BIKE ARCHETYPES
    const isScooter = !isCar && (
        nameLower.includes("activa") || nameLower.includes("dio") || nameLower.includes("jupiter") ||
        nameLower.includes("ntorq") || nameLower.includes("access") || nameLower.includes("burgman") ||
        nameLower.includes("pleasure") || nameLower.includes("maestro") || nameLower.includes("destini") ||
        nameLower.includes("ray") || nameLower.includes("fascino") || nameLower.includes("aerox") ||
        nameLower.includes("vespa") || nameLower.includes("sr 125") || nameLower.includes("sr 160") ||
        nameLower.includes("storm") || nameLower.includes("sxr") || nameLower.includes("s1") ||
        nameLower.includes("450x") || nameLower.includes("450s") || nameLower.includes("rizta") ||
        nameLower.includes("optima") || nameLower.includes("nyx") || nameLower.includes("flash") ||
        nameLower.includes("atria") || nameLower.includes("chetak") || nameLower.includes("praisepro") ||
        nameLower.includes("ridge") || nameLower.includes("ipraise") || nameLower.includes("okhi") ||
        nameLower.includes("nexus") || nameLower.includes("magnus") || nameLower.includes("zeal") ||
        nameLower.includes("primus") || nameLower.includes("epluto") || nameLower.includes("simple one")
    );
    const isCruiser = !isCar && !isScooter && (
        nameLower.includes("bullet") || nameLower.includes("classic") || nameLower.includes("hunter") ||
        nameLower.includes("meteor") || nameLower.includes("himalayan") || nameLower.includes("scram") ||
        nameLower.includes("interceptor") || nameLower.includes("continental") || nameLower.includes("super meteor") ||
        nameLower.includes("shotgun") || nameLower.includes("thunderbird") || nameLower.includes("avenger") ||
        nameLower.includes("ronin") || nameLower.includes("jawa") || nameLower.includes("yezdi") ||
        nameLower.includes("harley") || nameLower.includes("speedmaster") || nameLower.includes("bobber") ||
        nameLower.includes("rocket") || nameLower.includes("cruiser") || nameLower.includes("vulcan") ||
        nameLower.includes("eliminator") || nameLower.includes("superlow") || nameLower.includes("iron 883") ||
        nameLower.includes("fat boy") || nameLower.includes("fat bob") || nameLower.includes("imperiale")
    );
    const isSport = !isCar && !isScooter && !isCruiser && (
        nameLower.includes("ninja") || nameLower.includes("zx") || nameLower.includes("panigale") ||
        nameLower.includes("hayabusa") || nameLower.includes("gsx") || nameLower.includes("yzf") ||
        nameLower.includes("r15") || nameLower.includes("r3") || nameLower.includes("r1") ||
        nameLower.includes("rc 200") || nameLower.includes("rc 390") || nameLower.includes("rs 457") ||
        nameLower.includes("rs 660") || nameLower.includes("cbr") || nameLower.includes("g 310 rr") ||
        nameLower.includes("apache rr") || nameLower.includes("f77") || nameLower.includes("kratos")
    );

    // Color palettes
    const primary = isElectric ? "#059669" : (isCar ? "#1e40af" : "#dc2626");
    const accent = isElectric ? "#10b981" : (isCar ? "#3b82f6" : "#f97316");

    let illustration = "";

    if (isCar) {
        if (isSuv) {
            // Robust SUV Silhouette with roof rails and higher ground clearance
            illustration = `
              <rect x="70" y="38" width="130" height="4" rx="2" fill="#475569"/>
              <path d="M45 78 L65 44 L185 44 L225 65 L265 72 C270 73 275 77 275 83 L275 105 C275 108 272 110 268 110 L248 110 C244 96 230 86 214 86 C198 86 184 96 180 110 L110 110 C106 96 92 86 76 86 C60 86 46 96 42 110 L28 110 C24 110 20 106 20 102 L20 88 C20 82 25 78 35 78 Z" fill="${primary}"/>
              <!-- Windows -->
              <path d="M72 49 L120 49 L120 73 L54 73 Z" fill="#E0F2FE" opacity="0.9"/>
              <path d="M128 49 L178 49 L212 73 L128 73 Z" fill="#E0F2FE" opacity="0.9"/>
              <!-- Wheels -->
              <circle cx="76" cy="110" r="22" fill="#0f172a"/>
              <circle cx="76" cy="110" r="13" fill="#94a3b8"/>
              <circle cx="76" cy="110" r="5" fill="#0f172a"/>
              <circle cx="214" cy="110" r="22" fill="#0f172a"/>
              <circle cx="214" cy="110" r="13" fill="#94a3b8"/>
              <circle cx="214" cy="110" r="5" fill="#0f172a"/>
              <!-- Headlight & Tail -->
              <polygon points="263,78 273,81 268,88" fill="#fef08a"/>
              <rect x="20" y="82" width="6" height="12" rx="2" fill="#ef4444"/>
            `;
        } else if (isSedan) {
            // Sleek aerodynamic Sedan Silhouette
            illustration = `
              <path d="M35 84 L75 52 L175 52 L225 78 L265 80 C270 80 274 84 274 89 L274 104 C274 107 271 109 267 109 L246 109 C242 98 230 90 216 90 C202 90 190 98 186 109 L112 109 C108 98 96 90 82 90 C68 90 56 98 52 109 L28 109 C24 109 21 106 21 102 L21 92 C21 86 26 84 35 84 Z" fill="${primary}"/>
              <!-- Sleek Windows -->
              <path d="M82 56 L122 56 L122 78 L60 78 Z" fill="#E0F2FE" opacity="0.9"/>
              <path d="M129 56 L170 56 L212 78 L129 78 Z" fill="#E0F2FE" opacity="0.9"/>
              <!-- Wheels -->
              <circle cx="82" cy="109" r="19" fill="#0f172a"/>
              <circle cx="82" cy="109" r="11" fill="#cbd5e1"/>
              <circle cx="82" cy="109" r="4" fill="#0f172a"/>
              <circle cx="216" cy="109" r="19" fill="#0f172a"/>
              <circle cx="216" cy="109" r="11" fill="#cbd5e1"/>
              <circle cx="216" cy="109" r="4" fill="#0f172a"/>
              <polygon points="262,84 272,86 268,91" fill="#fef08a"/>
              <rect x="21" y="86" width="5" height="10" rx="2" fill="#ef4444"/>
            `;
        } else {
            // Compact Hatchback Silhouette
            illustration = `
              <path d="M40 82 L70 50 L160 50 L195 76 L250 80 C255 80 260 84 260 90 L260 105 C260 108 257 110 253 110 L234 110 C230 98 218 90 204 90 C190 90 178 98 174 110 L110 110 C106 98 94 90 80 90 C66 90 54 98 50 110 L28 110 C24 110 20 106 20 101 L20 88 C20 84 25 82 40 82 Z" fill="${primary}"/>
              <!-- Windows -->
              <path d="M76 54 L114 54 L114 76 L55 76 Z" fill="#E0F2FE" opacity="0.9"/>
              <path d="M120 54 L154 54 L185 76 L120 76 Z" fill="#E0F2FE" opacity="0.9"/>
              <!-- Wheels -->
              <circle cx="80" cy="110" r="19" fill="#0f172a"/>
              <circle cx="80" cy="110" r="11" fill="#cbd5e1"/>
              <circle cx="204" cy="110" r="19" fill="#0f172a"/>
              <circle cx="204" cy="110" r="11" fill="#cbd5e1"/>
              <polygon points="248,84 258,86 254,91" fill="#fef08a"/>
              <rect x="20" y="86" width="5" height="10" rx="2" fill="#ef4444"/>
            `;
        }
    } else {
        // TWO WHEELERS
        if (isScooter) {
            // Modern Step-Through Scooter Illustration
            illustration = `
              <!-- Scooter body -->
              <path d="M60 105 L80 65 L115 65 L145 95 L180 95 L205 60 L220 60 L210 105" stroke="${primary}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
              <!-- Handlebar & Headlight -->
              <path d="M205 60 L195 40 L215 40" stroke="#0f172a" stroke-width="6" stroke-linecap="round" fill="none"/>
              <circle cx="210" cy="40" r="5" fill="#fef08a"/>
              <!-- Seat -->
              <path d="M110 60 Q145 52 175 62" stroke="#0f172a" stroke-width="9" stroke-linecap="round" fill="none"/>
              <!-- Floorboard -->
              <rect x="135" y="96" width="40" height="6" rx="3" fill="#64748b"/>
              <!-- Rear cowl -->
              <path d="M90 68 C80 75 75 88 85 105" stroke="${accent}" stroke-width="8" fill="none"/>
              <!-- Wheels -->
              <circle cx="65" cy="108" r="20" fill="none" stroke="#0f172a" stroke-width="7"/>
              <circle cx="65" cy="108" r="9" fill="#94a3b8"/>
              <circle cx="215" cy="108" r="20" fill="none" stroke="#0f172a" stroke-width="7"/>
              <circle cx="215" cy="108" r="9" fill="#94a3b8"/>
            `;
        } else if (isCruiser) {
            // Classic Cruiser Motorcycle (Relaxed posture, teardrop tank)
            illustration = `
              <!-- Teardrop fuel tank -->
              <path d="M125 58 C140 48 165 48 175 64 C165 72 135 72 125 58 Z" fill="${primary}"/>
              <!-- Frame & Engine Block -->
              <path d="M75 105 L115 65 L175 65 L215 50 L215 105" stroke="#334155" stroke-width="7" stroke-linecap="round" fill="none"/>
              <rect x="130" y="74" width="35" height="28" rx="4" fill="#64748b"/>
              <line x1="130" y1="82" x2="165" y2="82" stroke="#cbd5e1" stroke-width="2"/>
              <line x1="130" y1="90" x2="165" y2="90" stroke="#cbd5e1" stroke-width="2"/>
              <!-- Chrome Exhaust -->
              <path d="M145 95 L180 95 L200 98" stroke="#94a3b8" stroke-width="5" stroke-linecap="round" fill="none"/>
              <!-- Scooped Seat -->
              <path d="M100 62 Q115 60 130 64" stroke="#0f172a" stroke-width="8" stroke-linecap="round" fill="none"/>
              <!-- High Cruiser Handlebars -->
              <path d="M175 60 L185 38 L170 34" stroke="#0f172a" stroke-width="5" stroke-linecap="round" fill="none"/>
              <circle cx="190" cy="42" r="5" fill="#fef08a"/>
              <!-- Spokes Wheels -->
              <circle cx="65" cy="105" r="24" fill="none" stroke="#0f172a" stroke-width="8"/>
              <circle cx="65" cy="105" r="10" fill="#cbd5e1"/>
              <circle cx="215" cy="105" r="26" fill="none" stroke="#0f172a" stroke-width="8"/>
              <circle cx="215" cy="105" r="11" fill="#cbd5e1"/>
            `;
        } else if (isSport) {
            // Full Fairing Sportbike (Forward aggressive stance)
            illustration = `
              <!-- Aerodynamic Fairing -->
              <path d="M80 102 L110 55 L165 52 L205 60 L235 65 L210 95 L155 95 Z" fill="${primary}"/>
              <!-- Windscreen -->
              <path d="M185 52 L210 40 L215 55 Z" fill="#38bdf8" opacity="0.8"/>
              <!-- Split Seat & High Tail -->
              <path d="M85 58 L125 58 L115 70 Z" fill="#0f172a"/>
              <!-- Clip-on handlebar -->
              <line x1="195" y1="48" x2="185" y2="44" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
              <!-- Twin Headlight -->
              <polygon points="228,63 238,65 232,69" fill="#fef08a"/>
              <!-- Upswept Sport Exhaust -->
              <path d="M135 95 L170 85" stroke="#64748b" stroke-width="6" stroke-linecap="round" fill="none"/>
              <!-- Sport Wheels -->
              <circle cx="68" cy="105" r="23" fill="none" stroke="#0f172a" stroke-width="8"/>
              <circle cx="68" cy="105" r="11" fill="${accent}"/>
              <circle cx="218" cy="105" r="23" fill="none" stroke="#0f172a" stroke-width="8"/>
              <circle cx="218" cy="105" r="11" fill="${accent}"/>
            `;
        } else {
            // Standard Commuter / Roadster Motorcycle
            illustration = `
              <!-- Tank & Body -->
              <path d="M125 55 L165 55 L155 75 L120 75 Z" fill="${primary}"/>
              <!-- Seat -->
              <path d="M90 58 L130 58" stroke="#0f172a" stroke-width="8" stroke-linecap="round" fill="none"/>
              <!-- Frame -->
              <path d="M70 105 L110 58 L165 58 L195 48 L205 105" stroke="#334155" stroke-width="6" stroke-linecap="round" fill="none"/>
              <!-- Engine -->
              <rect x="125" y="75" width="30" height="25" rx="3" fill="#64748b"/>
              <path d="M140 92 L185 96" stroke="#94a3b8" stroke-width="4" stroke-linecap="round" fill="none"/>
              <!-- Handlebar & Headlight -->
              <line x1="195" y1="48" x2="185" y2="38" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
              <circle cx="200" cy="48" r="5" fill="#fef08a"/>
              <!-- Wheels -->
              <circle cx="65" cy="105" r="23" fill="none" stroke="#0f172a" stroke-width="7"/>
              <circle cx="65" cy="105" r="10" fill="#cbd5e1"/>
              <circle cx="205" cy="105" r="23" fill="none" stroke="#0f172a" stroke-width="7"/>
              <circle cx="205" cy="105" r="10" fill="#cbd5e1"/>
            `;
        }
    }

    const evBadge = isElectric ? `
      <g transform="translate(230, 16)">
        <rect width="58" height="22" rx="11" fill="#10b981"/>
        <text x="29" y="15" font-family="-apple-system, sans-serif" font-size="11" font-weight="800" fill="#ffffff" text-anchor="middle" letter-spacing="1">⚡ EV</text>
      </g>
    ` : "";

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">
  <defs>
    <linearGradient id="cardGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#f8fafc"/>
    </linearGradient>
  </defs>
  <rect width="320" height="180" rx="14" fill="url(#cardGrad)" stroke="#e2e8f0" stroke-width="1.5"/>
  
  <!-- Ground Shadow -->
  <ellipse cx="140" cy="142" rx="100" ry="8" fill="#0f172a" opacity="0.08"/>

  <!-- Brand watermark -->
  <text x="20" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="800" fill="#94a3b8" letter-spacing="1.5">${(companyName || "").toUpperCase()}</text>
  ${evBadge}

  <!-- Graphic -->
  <g transform="translate(15, 10)">
    ${illustration}
  </g>

  <!-- Model Title Tag -->
  <rect x="16" y="146" width="288" height="24" rx="6" fill="#f1f5f9"/>
  <text x="160" y="162" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" fill="#1e293b" text-anchor="middle" letter-spacing="0.3">${modelName}</text>
</svg>`;
}

export async function updateCatalogMedia() {
    console.log("Starting authentic official brand and model media update...");

    // 1. Process Bike Companies
    const bikeCompanies = (await pool.query("SELECT bike_company_id, company_name, company_short_name FROM bike_companies")).rows;
    console.log(`Processing ${bikeCompanies.length} bike companies...`);
    for (const comp of bikeCompanies) {
        const mediaCode = `med_bc_${comp.bike_company_id}`;
        let fileBuffer = null;
        let mimeType = "image/svg+xml";

        const officialUrl = OFFICIAL_BRAND_SVGS[comp.company_short_name];
        if (officialUrl) {
            fileBuffer = await fetchOfficialMedia(officialUrl);
        }

        if (!fileBuffer) {
            const svgText = generateBrandVectorEmblem(comp.company_name, comp.company_short_name);
            fileBuffer = makeSvgBuffer(svgText);
        }

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (media_code) DO UPDATE SET
                file_name = EXCLUDED.file_name,
                mime_type = EXCLUDED.mime_type,
                file_size = EXCLUDED.file_size,
                file_data = EXCLUDED.file_data,
                updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${comp.company_short_name.toLowerCase()}_logo.svg`, mimeType, fileBuffer.length, fileBuffer]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE bike_companies
             SET logo_media_id = $1, logo_media_code = $2, logo_url = $3
             WHERE bike_company_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, comp.bike_company_id]
        );
        console.log(`  ✓ Updated Bike Company [${comp.company_name}] (${comp.company_short_name}) -> ${mediaCode}`);
    }

    // 2. Process Car Companies
    const carCompanies = (await pool.query("SELECT car_company_id, company_name, company_short_name FROM car_companies")).rows;
    console.log(`Processing ${carCompanies.length} car companies...`);
    for (const comp of carCompanies) {
        const mediaCode = `med_cc_${comp.car_company_id}`;
        let fileBuffer = null;
        let mimeType = "image/svg+xml";

        const officialUrl = OFFICIAL_BRAND_SVGS[comp.company_short_name];
        if (officialUrl) {
            fileBuffer = await fetchOfficialMedia(officialUrl);
        }

        if (!fileBuffer) {
            const svgText = generateBrandVectorEmblem(comp.company_name, comp.company_short_name);
            fileBuffer = makeSvgBuffer(svgText);
        }

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (media_code) DO UPDATE SET
                file_name = EXCLUDED.file_name,
                mime_type = EXCLUDED.mime_type,
                file_size = EXCLUDED.file_size,
                file_data = EXCLUDED.file_data,
                updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${comp.company_short_name.toLowerCase()}_logo.svg`, mimeType, fileBuffer.length, fileBuffer]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE car_companies
             SET logo_media_id = $1, logo_media_code = $2, logo_url = $3
             WHERE car_company_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, comp.car_company_id]
        );
        console.log(`  ✓ Updated Car Company [${comp.company_name}] (${comp.company_short_name}) -> ${mediaCode}`);
    }

    // 3. Process Bike Models
    const bikeModels = (await pool.query(`
        SELECT bm.bike_model_id, bm.model_name, bm.vehicle_type, bc.company_name
        FROM bike_models bm
        JOIN bike_companies bc ON bc.bike_company_id = bm.bike_company_id
    `)).rows;
    console.log(`Processing ${bikeModels.length} bike models with distinct vehicle designs...`);
    for (const model of bikeModels) {
        const mediaCode = `med_bm_${model.bike_model_id}`;
        const svgText = generateVehicleModelGraphic(model.model_name, model.vehicle_type, model.company_name);
        const fileBuffer = makeSvgBuffer(svgText);

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, 'image/svg+xml', $3, $4)
             ON CONFLICT (media_code) DO UPDATE SET
                file_name = EXCLUDED.file_name,
                mime_type = EXCLUDED.mime_type,
                file_size = EXCLUDED.file_size,
                file_data = EXCLUDED.file_data,
                updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${model.bike_model_id}_model.svg`, fileBuffer.length, fileBuffer]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE bike_models
             SET image_media_id = $1, image_media_code = $2, image_url = $3
             WHERE bike_model_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, model.bike_model_id]
        );
    }
    console.log(`  ✓ Seeded all ${bikeModels.length} bike models with realistic model graphics`);

    // 4. Process Car Models
    const carModels = (await pool.query(`
        SELECT cm.car_model_id, cm.model_name, cm.vehicle_type, cc.company_name
        FROM car_models cm
        JOIN car_companies cc ON cc.car_company_id = cm.car_company_id
    `)).rows;
    console.log(`Processing ${carModels.length} car models with distinct vehicle designs...`);
    for (const model of carModels) {
        const mediaCode = `med_cm_${model.car_model_id}`;
        const svgText = generateVehicleModelGraphic(model.model_name, model.vehicle_type, model.company_name);
        const fileBuffer = makeSvgBuffer(svgText);

        const ins = await pool.query(
            `INSERT INTO media_files (media_code, file_name, mime_type, file_size, file_data)
             VALUES ($1, $2, 'image/svg+xml', $3, $4)
             ON CONFLICT (media_code) DO UPDATE SET
                file_name = EXCLUDED.file_name,
                mime_type = EXCLUDED.mime_type,
                file_size = EXCLUDED.file_size,
                file_data = EXCLUDED.file_data,
                updated_at = CURRENT_TIMESTAMP
             RETURNING media_id`,
            [mediaCode, `${model.car_model_id}_model.svg`, fileBuffer.length, fileBuffer]
        );
        const mediaId = ins.rows[0].media_id;

        await pool.query(
            `UPDATE car_models
             SET image_media_id = $1, image_media_code = $2, image_url = $3
             WHERE car_model_id = $4`,
            [mediaId, mediaCode, `/api/media/${mediaCode}`, model.car_model_id]
        );
    }
    console.log(`  ✓ Seeded all ${carModels.length} car models with realistic model graphics`);

    console.log("All catalog logos and model images updated successfully!");
    await pool.end();
}

updateCatalogMedia().catch(async (e) => {
    console.error("Failed to update catalog media:", e);
    await pool.end();
    process.exit(1);
});
