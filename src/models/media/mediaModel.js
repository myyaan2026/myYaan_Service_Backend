import pool from "../../config/db.js";
import { generateMediaCode, encryptMediaId, decryptMediaId } from "../../utils/mediaSecurity.js";

/**
 * Saves a binary image directly into the database.
 * 
 * @param {Object} options
 * @param {string} options.fileName
 * @param {string} options.mimeType
 * @param {Buffer} options.fileData - Raw binary buffer
 * @param {number|null} options.userId
 * @returns {Promise<Object>} Stored media metadata including secure mediaId and direct URL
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

    const result = await pool.query(
        `INSERT INTO media_files
            (media_code, file_name, mime_type, file_size, file_data, user_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING media_id AS "mediaId",
                   media_code AS "mediaCode",
                   uuid_token AS "uuidToken",
                   file_name AS "fileName",
                   mime_type AS "mimeType",
                   file_size AS "fileSize",
                   created_at AS "createdAt"`,
        [
            mediaCode,
            fileName || "upload.jpg",
            mimeType || "application/octet-stream",
            fileSize,
            rawBuffer,
            userId ? Number(userId) : null,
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
        createdAt: row.createdAt,
    };
};

/**
 * Retrieves a media file and its binary data by any supported identifier:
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
                        file_data AS "fileData", created_at AS "createdAt", updated_at AS "updatedAt"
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
                    file_data AS "fileData", created_at AS "createdAt", updated_at AS "updatedAt"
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
                    file_data AS "fileData", created_at AS "createdAt", updated_at AS "updatedAt"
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
                    file_data AS "fileData", created_at AS "createdAt", updated_at AS "updatedAt"
             FROM media_files WHERE media_id = $1`,
            [Number(raw)]
        );
        if (res.rowCount) return res.rows[0];
    }

    return null;
};

/**
 * Resolves any media identifier into a valid { mediaId (numeric), mediaCode, url }.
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
    };
};
