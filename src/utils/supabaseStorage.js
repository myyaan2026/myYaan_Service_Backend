import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
const DEFAULT_BUCKET = process.env.SUPABASE_MEDIA_BUCKET || "media";

let supabaseClient = null;

export const getSupabaseClient = () => {
    if (!supabaseClient) {
        if (!SUPABASE_URL || !SUPABASE_KEY) {
            throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_PUBLISHABLE_KEY) must be configured in environment variables.");
        }
        supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
            auth: { persistSession: false },
        });
    }
    return supabaseClient;
};

/**
 * Uploads a binary buffer to Supabase File Storage bucket.
 * 
 * @param {Object} options
 * @param {Buffer} options.buffer - Raw binary data
 * @param {string} options.path - Destination object path (e.g. "med_abc123.png")
 * @param {string} options.mimeType - File content type (e.g. "image/png")
 * @param {string} [options.bucket] - Storage bucket name (defaults to "media")
 * @returns {Promise<{ path: string, publicUrl: string }>}
 */
export const uploadToStorage = async ({
    buffer,
    path,
    mimeType = "application/octet-stream",
    bucket = DEFAULT_BUCKET,
}) => {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase.storage
        .from(bucket)
        .upload(path, buffer, {
            contentType: mimeType,
            upsert: true,
            cacheControl: "31536000",
        });

    if (error) {
        throw new Error(`Failed to upload file to Supabase Storage (${bucket}/${path}): ${error.message}`);
    }

    const { data: urlData } = supabase.storage
        .from(bucket)
        .getPublicUrl(path);

    return {
        path: data.path,
        publicUrl: urlData.publicUrl,
    };
};

/**
 * Generates the public CDN URL for a file stored in Supabase Storage.
 * 
 * @param {string} path 
 * @param {string} [bucket] 
 * @returns {string}
 */
export const getPublicStorageUrl = (path, bucket = DEFAULT_BUCKET) => {
    const supabase = getSupabaseClient();
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl;
};

/**
 * Removes one or more files from Supabase Storage.
 * 
 * @param {string[]} paths 
 * @param {string} [bucket] 
 */
export const deleteFromStorage = async (paths, bucket = DEFAULT_BUCKET) => {
    if (!paths || paths.length === 0) return;
    const supabase = getSupabaseClient();
    await supabase.storage.from(bucket).remove(paths);
};

export default {
    getSupabaseClient,
    uploadToStorage,
    getPublicStorageUrl,
    deleteFromStorage,
};

