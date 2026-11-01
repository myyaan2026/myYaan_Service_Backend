import pool from "../../config/db.js";
import { generateMediaCode, encryptMediaId, decryptMediaId } from "../../utils/mediaSecurity.js";
import { uploadToStorage } from "../../utils/supabaseStorage.js";

const MIME_EXT_MAP = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/gif": "gif",
};

export const getExtensionFromMime = (mimeType, fallbackFileName = "") => {
    if (fallbackFileName && fallbackFileName.includes(".")) {
        const ext = fallbackFileName.split(".").pop().toLowerCase();
        if (ext && ext.length <= 4) return ext;
    }
    return MIME_EXT_MAP[mimeType?.toLowerCase()] || "jpg";
};

/**
 * Saves a binary image directly into Supabase File Storage,
 * and records metadata and public storage reference in PostgreSQL.
 * 
 * @param {Object} options
 * @param {string} options.fileName
 * @param {string} options.mimeType
 * @param {Buffer} options.fileData - Raw binary buffer
 * @param {number|null} options.userId
 * @returns {Promise<Object>} Stored media metadata including secure mediaId, relative URL, and direct CDN URL
 */
export const saveMediaFile = async ({
    fileName,
    mimeType,
    fileData,
    fileBuffer,
    userId = null,
}) => {
    const rawBuffer = Buffer.isBuffer(fileData) ? fileData : Buffer.isBuffer(fileBuffer) ? fileBuffer : null;
    if (!rawBuffer || rawBuffer.length === 0) {
        throw new Error("Invalid or empty file data buffer");
    }

    const mediaCode = generateMediaCode();
    const fileSize = rawBuffer.length;
    const finalMime = mimeType || "application/octet-stream";
    const extension = getExtensionFromMime(finalMime, fileName);
    const storagePath = `${mediaCode}.${extension}`;

    let storageUrl = null;
    let storageBucket = null;
    let finalStoragePath = null;
    let fileDataToSave = null;

    // 1. Attempt upload to Supabase File Storage (1 GB quota)
    try {
        const uploadResult = await uploadToStorage({
            buffer: rawBuffer,
            path: storagePath,
            mimeType: finalMime,
            bucket: "media",
        });
        storageUrl = uploadResult.publicUrl;
        storageBucket = "media";
        finalStoragePath = storagePath;
        fileDataToSave = null; // file is safely in cloud storage, preserving DB size
    } catch (storageErr) {
        console.warn(`Supabase Storage upload warning: ${storageErr.message}. Falling back to database storage.`);
        storageUrl = null;
        storageBucket = null;
        finalStoragePath = null;
        fileDataToSave = rawBuffer; // fallback to DB buffer so user upload never breaks
    }

    // 2. Store metadata in PostgreSQL
    const result = await pool.query(
        `INSERT INTO media_files
            (media_code, file_name, mime_type, file_size, file_data, user_id, storage_bucket, storage_path, storage_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING media_id AS "mediaId",
                   media_code AS "mediaCode",
                   uuid_token AS "uuidToken",
                   file_name AS "fileName",
                   mime_type AS "mimeType",
                   file_size AS "fileSize",
                   storage_bucket AS "storageBucket",
                   storage_path AS "storagePath",
                   storage_url AS "storageUrl",
                   created_at AS "createdAt"`,
        [
            mediaCode,
            fileName || `upload.${extension}`,
            finalMime,
            fileSize,
            fileDataToSave,
            userId ? Number(userId) : null,
            storageBucket,
            finalStoragePath,
            storageUrl,
        ]
    );

    const row = result.rows[0];
    const numericId = Number(row.mediaId);
    const encryptedId = encryptMediaId(numericId);

    return {
        mediaId: row.mediaCode,
        mediaCode: row.mediaCode,
        numericId,
        uuidToken: row.uuidToken,
        encryptedId,
        fileName: row.fileName,
        mimeType: row.mimeType,
        fileSize: Number(row.fileSize),
        url: `/api/media/${row.mediaCode}`,
        storageUrl: row.storageUrl,
        createdAt: row.createdAt,
    };
};

/**
 * Retrieves a media file metadata by any supported identifier:
 * - Opaque mediaCode: "med_..."
 * - Encrypted token: "med_enc_..."
 * - UUID token: "5f873dbd-..."
 * - Database numeric ID: 5
 * 
 * @param {string|number} identifier
 * @returns {Promise<Object|null>}
 */
export const getMediaByIdentifier = async (identifier) => {
    if (!identifier) return null;
    const raw = String(identifier).trim();

    // 1. Try decrypting if it's an encrypted token
    if (raw.startsWith("med_enc_")) {
        const decryptedId = decryptMediaId(raw);
        if (decryptedId) {
            const res = await pool.query(
                `SELECT media_id AS "mediaId", media_code AS "mediaCode", uuid_token AS "uuidToken",
                        file_name AS "fileName", mime_type AS "mimeType", file_size AS "fileSize",
                        file_data AS "fileData", storage_bucket AS "storageBucket",
                        storage_path AS "storagePath", storage_url AS "storageUrl",
                        created_at AS "createdAt", updated_at AS "updatedAt"
                 FROM media_files WHERE media_id = $1`,
                [decryptedId]
            );
            if (res.rowCount) return res.rows[0];
        }
    }

    // 2. Try looking up by media_code
    if (raw.startsWith("med_") && !raw.startsWith("med_enc_")) {
        const res = await pool.query(
            `SELECT media_id AS "mediaId", media_code AS "mediaCode", uuid_token AS "uuidToken",
                    file_name AS "fileName", mime_type AS "mimeType", file_size AS "fileSize",
                    file_data AS "fileData", storage_bucket AS "storageBucket",
                    storage_path AS "storagePath", storage_url AS "storageUrl",
                    created_at AS "createdAt", updated_at AS "updatedAt"
             FROM media_files WHERE media_code = $1`,
            [raw]
        );
        if (res.rowCount) return res.rows[0];
    }

    // 3. Try looking up by UUID token
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
        const res = await pool.query(
            `SELECT media_id AS "mediaId", media_code AS "mediaCode", uuid_token AS "uuidToken",
                    file_name AS "fileName", mime_type AS "mimeType", file_size AS "fileSize",
                    file_data AS "fileData", storage_bucket AS "storageBucket",
                    storage_path AS "storagePath", storage_url AS "storageUrl",
                    created_at AS "createdAt", updated_at AS "updatedAt"
             FROM media_files WHERE uuid_token = $1::uuid`,
            [raw]
        );
        if (res.rowCount) return res.rows[0];
    }

    // 4. Try looking up by numeric ID
    if (/^\d+$/.test(raw)) {
        const res = await pool.query(
            `SELECT media_id AS "mediaId", media_code AS "mediaCode", uuid_token AS "uuidToken",
                    file_name AS "fileName", mime_type AS "mimeType", file_size AS "fileSize",
                    file_data AS "fileData", storage_bucket AS "storageBucket",
                    storage_path AS "storagePath", storage_url AS "storageUrl",
                    created_at AS "createdAt", updated_at AS "updatedAt"
             FROM media_files WHERE media_id = $1`,
            [Number(raw)]
        );
        if (res.rowCount) return res.rows[0];
    }

    return null;
};

/**
 * Resolves any media identifier into a valid { numericId, mediaCode, url, storageUrl }.
 * Used when updating foreign keys in other models.
 */
export const resolveMediaReference = async (identifier) => {
    if (!identifier) return null;
    const media = await getMediaByIdentifier(identifier);
    if (!media) return null;
    return {
        numericId: Number(media.mediaId),
        mediaCode: media.mediaCode,
        url: `/api/media/${media.mediaCode}`,
        storageUrl: media.storageUrl || null,
    };
};
