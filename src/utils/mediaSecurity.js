import crypto from "node:crypto";

const ENCRYPTION_SECRET = process.env.MEDIA_ENCRYPTION_SECRET || process.env.JWT_SECRET || "myyaan_super_secure_media_secret_key_32_bytes!!";
// Derive a 32-byte key using SHA-256
const KEY = crypto.createHash("sha256").update(ENCRYPTION_SECRET).digest();

/**
 * Generates an unguessable, cryptographically secure media identifier code.
 * Format: med_<32-hex-characters>
 */
export const generateMediaCode = () => {
    const randomHex = crypto.randomBytes(16).toString("hex");
    return `med_${randomHex}`;
};

/**
 * Encrypts an integer database ID into a tamper-proof, URL-safe AES-256-GCM token.
 * 
 * @param {number|string} id 
 * @returns {string} Encrypted media token (e.g. "med_enc_...")
 */
export const encryptMediaId = (id) => {
    if (!id) return null;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
    const payload = JSON.stringify({ id: Number(id), ts: Date.now() });
    const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const packed = Buffer.concat([iv, authTag, encrypted]);
    return `med_enc_${packed.toString("base64url")}`;
};

/**
 * Decrypts a media token back to its original integer database ID.
 * Returns null if the token is invalid or tampered with.
 * 
 * @param {string} token 
 * @returns {number|null}
 */
export const decryptMediaId = (token) => {
    if (!token || typeof token !== "string" || !token.startsWith("med_enc_")) {
        return null;
    }

    try {
        const raw = token.slice("med_enc_".length);
        const packed = Buffer.from(raw, "base64url");
        if (packed.length < 28) return null; // 12 iv + 16 tag = 28 min

        const iv = packed.subarray(0, 12);
        const authTag = packed.subarray(12, 28);
        const encrypted = packed.subarray(28);

        const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
        decipher.setAuthTag(authTag);
        const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
        const data = JSON.parse(decrypted.toString("utf8"));
        return Number.isSafeInteger(data.id) ? data.id : null;
    } catch {
        return null;
    }
};

/**
 * Validates if an identifier matches expected media patterns:
 * - Opaque code: med_<hex>
 * - Encrypted token: med_enc_<base64url>
 * - UUIDv4: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
 * - Raw numeric ID: positive integer
 */
export const isMediaIdentifier = (val) => {
    if (!val || typeof val !== "string") return false;
    const str = val.trim();
    if (str.startsWith("med_")) return true;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)) return true;
    if (/^\d+$/.test(str) && Number(str) > 0) return true;
    return false;
};

