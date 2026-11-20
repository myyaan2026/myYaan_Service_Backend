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

const MAX_FILE_SIZE = 4 * 1024 * 1024; // 4 MB

// Configure multer memory storage (stores file in memory buffer before uploading to Supabase File Storage)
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
            if (err.code === "LIMIT_FILE_SIZE") {
                return sendResponse(
                    res,
                    400,
                    "Image is too large. Please upload an image less than 4 MB."
                );
            }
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
 * Uploads an image to Supabase File Storage and records metadata in the database.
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
            const raw = req.body?.file ||
                        req.body?.image ||
                        req.body?.media ||
                        req.body?.fileBase64 ||
                        req.body?.imageBase64 ||
                        req.body?.profilePic ||
                        req.body?.serviceCenterPic ||
                        req.body?.profile_image ||
                        req.body?.service_center_image;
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
            return sendResponse(res, 400, "Image is too large. Please upload an image less than 4 MB.");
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

export const mediaCache = new Map();
const MAX_CACHE_ITEMS = 500;

export const invalidateMediaCache = (mediaCode) => {
    if (mediaCode) {
        mediaCache.delete(mediaCode);
    } else {
        mediaCache.clear();
    }
};

/**
 * GET /api/media/:mediaId
 * Delivers the direct binary image with proper Content-Type, inline disposition, and caching headers.
 * Fetches from Supabase File Storage with memory caching so mobile apps receive a seamless 200 OK.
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

        const etag = `"${media.mediaCode}_${media.fileSize || 0}"`;
        if (req.headers["if-none-match"] === etag) {
            return res.status(304).end();
        }

        let buffer = null;
        const currentUpdatedTime = new Date(media.updatedAt || media.createdAt || 0).getTime();

        // Check in-memory cache first for instant sub-millisecond response
        if (mediaCache.has(media.mediaCode)) {
            const cached = mediaCache.get(media.mediaCode);
            if (cached && cached.updatedTime === currentUpdatedTime) {
                buffer = cached.buffer;
            } else {
                mediaCache.delete(media.mediaCode);
            }
        }

        if (!buffer) {
            if (media.storageUrl) {
                try {
                    const response = await fetch(media.storageUrl);
                    if (response.ok) {
                        buffer = Buffer.from(await response.arrayBuffer());
                        if (mediaCache.size >= MAX_CACHE_ITEMS) {
                            const firstKey = mediaCache.keys().next().value;
                            mediaCache.delete(firstKey);
                        }
                        mediaCache.set(media.mediaCode, { buffer, updatedTime: currentUpdatedTime });
                    }
                } catch (fetchErr) {
                    console.warn(`Failed to fetch media from storageUrl: ${fetchErr.message}`);
                }
            }
            if (!buffer && media.fileData) {
                buffer = media.fileData;
            }
        }

        if (!buffer || buffer.length === 0) {
            return res.status(404).json({ status: 404, message: "Image data not found" });
        }

        res.setHeader("Content-Type", media.mimeType);
        res.setHeader("Content-Length", buffer.length);
        res.setHeader("Content-Disposition", "inline");
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.setHeader("ETag", etag);
        if (media.updatedAt || media.createdAt) {
            res.setHeader("Last-Modified", new Date(media.updatedAt || media.createdAt).toUTCString());
        }

        return res.status(200).end(buffer);
    } catch (error) {
        return next(error);
    }
};



