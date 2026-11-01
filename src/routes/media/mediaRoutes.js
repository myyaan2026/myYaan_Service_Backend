import express from "express";
import { uploadMiddleware, uploadMedia, getMedia } from "../../controller/media/mediaController.js";
import { authenticate } from "../../middlewares/auth.js";

const router = express.Router();

// Optional authentication middleware: if bearer token is present, populate req.auth, otherwise continue
const optionalAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        return authenticate(req, res, next);
    }
    return next();
};

// 1. Upload image to Supabase File Storage (returns secure mediaId and URLs)
router.post("/media/upload", optionalAuth, uploadMiddleware, uploadMedia);

// 2. Fetch/stream direct binary image using mediaId
router.get("/media/:mediaId", getMedia);

export default router;

