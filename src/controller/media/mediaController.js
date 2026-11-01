import multer from "multer";
import { saveMediaFile, getMediaByIdentifier } from "../../models/media/mediaModel.js";
import { sendResponse } from "../../utils/response.js";

const ALLOWED_MIME_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/svg+xml",
    "image/gif",
]);

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

// Configure multer memory storage (stores file in memory buffer before writing to DB BYTEA)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
            cb(null, true);
        } else {
            cb(new Error(`Unsupported file type: ${file.mimetype}. Allowed: JPEG, PNG, WEBP, SVG, GIF.`));
        }
    },
});

export const uploadMiddleware = (req, res, next) => {
    upload.any()(req, res, (err) => {
        if (err) {
            return sendResponse(res, 400, err.message || "Failed to process uploaded file");
        }
        if (req.files && req.files.length > 0) {
            req.file = req.files[0];
        }
        next();
    });
};

/**
 * POST /api/media/upload
 * Uploads an image directly into the database and returns its encrypted/secure mediaId.
 * Supports:
 * 1. multipart/form-data with any image field (e.g. "file", "image", "profilePic", "serviceCenterPic", "media")
 * 2. application/json with base64 data URI (e.g. { file: "data:image/png;base64,...", fileName: "img.png" })
 */
export const uploadMedia = async (req, res, next) => {
    try {
        let fileBuffer = null;
        let fileName = "upload.jpg";
        let mimeType = "image/jpeg";

        // Case 1: Multer parsed file
        if (req.file) {
            fileBuffer = req.file.buffer;
            fileName = req.file.originalname || fileName;
            mimeType = req.file.mimetype || mimeType;
        } else {
            // Case 2: Base64 string payload
            const raw = req.body?.file || req.body?.image || req.body?.media || req.body?.fileBase64 || req.body?.imageBase64;
            if (raw && typeof raw === "string") {
                const trimmed = raw.trim();
                const matches = trimmed.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
                if (matches) {
                    mimeType = matches[1].toLowerCase();
                    fileBuffer = Buffer.from(matches[2], "base64");
                } else {
                    fileBuffer = Buffer.from(trimmed, "base64");
                    mimeType = req.body?.mimeType || "image/jpeg";
                }
                fileName = req.body?.fileName || fileName;
            }
        }

        if (!fileBuffer || fileBuffer.length === 0) {
            return sendResponse(res, 400, "Please provide a valid image file via multipart form-data ('file') or base64");
        }

        if (fileBuffer.length > MAX_FILE_SIZE) {
            return sendResponse(res, 400, "File size exceeds the 10 MB limit");
        }

        if (!ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
            return sendResponse(res, 400, `Unsupported file type: ${mimeType}. Allowed: JPEG, PNG, WEBP, SVG, GIF.`);
        }

        const userId = req.auth?.userId || null;
        const media = await saveMediaFile({
            fileName,
            mimeType,
            fileData: fileBuffer,
            userId,
        });

        return sendResponse(res, 201, "Image uploaded successfully", {
            mediaId: media.mediaId,
            encryptedId: media.encryptedId,
            url: media.url,
            storageUrl: media.storageUrl,
            fileName: media.fileName,
            mimeType: media.mimeType,
            fileSize: media.fileSize,
        });
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/media/:mediaId
 * Delivers the image.
 * 1. If stored in Supabase File Storage, redirects (302) to the public CDN URL.
 * 2. If client requests direct streaming (?stream=true), streams directly from storage.
 * 3. Falls back to database fileData if unmigrated.
 */
export const getMedia = async (req, res, next) => {
    try {
        const { mediaId } = req.params;
        if (!mediaId) {
            return res.status(400).json({ status: 400, message: "Media ID is required" });
        }

        const media = await getMediaByIdentifier(mediaId);
        if (!media) {
            return res.status(404).json({ status: 404, message: "Image not found" });
        }

        // 1. Supabase Storage: Direct fast CDN redirect or stream
        if (media.storageUrl) {
            if (req.query.stream === "true") {
                const response = await fetch(media.storageUrl);
                if (!response.ok) {
                    return res.status(response.status).json({ status: response.status, message: "Failed to fetch from storage" });
                }
                res.setHeader("Content-Type", media.mimeType);
                res.setHeader("Content-Length", media.fileSize);
                res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
                const buffer = Buffer.from(await response.arrayBuffer());
                return res.end(buffer);
            }
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            return res.redirect(302, media.storageUrl);
        }

        // 2. Fallback to direct DB buffer if file_data is present
        if (media.fileData) {
            const etag = `"${media.mediaCode}"`;
            if (req.headers["if-none-match"] === etag) {
                return res.status(304).end();
            }

            res.setHeader("Content-Type", media.mimeType);
            res.setHeader("Content-Length", media.fileData.length);
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            res.setHeader("ETag", etag);
            if (media.updatedAt || media.createdAt) {
                res.setHeader("Last-Modified", new Date(media.updatedAt || media.createdAt).toUTCString());
            }

            return res.end(media.fileData);
        }

        return res.status(404).json({ status: 404, message: "Image data not found" });
    } catch (error) {
        return next(error);
    }
};


