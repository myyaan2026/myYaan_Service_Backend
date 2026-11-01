import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config();

export const getSupabaseUrl = () => {
    return process.env.SUPABASE_URL || "https://foacywcltwlwwqiecqxr.supabase.co";
};

export const getSupabaseKey = () => {
    return process.env.SUPABASE_SECRET_KEY ||
           process.env.SUPABASE_PUBLISHABLE_KEY ||
           process.env.SUPABASE_KEY ||
           "sb_secret_4w2f_ahRBjOl7MoK1B7EXw_crrgTvh6";
};

const DEFAULT_BUCKET = process.env.SUPABASE_MEDIA_BUCKET || "media";

let supabaseClient = null;

export const getSupabaseClient = () => {
    if (!supabaseClient) {
        const url = getSupabaseUrl();
        const key = getSupabaseKey();
        supabaseClient = createClient(url, key, {
            auth: { persistSession: false },
        });
    }
    return supabaseClient;
};

/**
 * Uploads a binary buffer to Supabase File Storage bucket.
 * Uses native fetch for maximum reliability in serverless environments (e.g. Vercel),
 * with zero external runtime package dependencies.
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
    const supabaseUrl = getSupabaseUrl();
    const supabaseKey = getSupabaseKey();

    if (!supabaseUrl || !supabaseKey) {
        throw new Error("Supabase Storage configuration missing: SUPABASE_URL or SUPABASE_SECRET_KEY not set.");
    }

    const endpoint = `${supabaseUrl}/storage/v1/object/${bucket}/${encodeURIComponent(path)}`;
    const response = await fetch(endpoint, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${supabaseKey}`,
            "apikey": supabaseKey,
            "Content-Type": mimeType,
            "x-upsert": "true",
        },
        body: buffer,
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Failed to upload file to Supabase Storage (${bucket}/${path}) [${response.status}]: ${errorText}`);
    }

    const publicUrl = `${supabaseUrl}/storage/v1/object/public/${bucket}/${path}`;
    return {
        path,
        publicUrl,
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

