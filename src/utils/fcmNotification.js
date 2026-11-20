import fs from "node:fs";
import path from "node:path";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import pool from "../config/db.js";

let firebaseInitialized = false;
let initAttempted = false;

/**
 * Initialize Firebase Admin SDK safely.
 * Supports:
 *  1. FIREBASE_SERVICE_ACCOUNT_PATH (file path)
 *  2. FIREBASE_SERVICE_ACCOUNT_JSON (raw JSON string or base64)
 *  3. Individual env vars: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
 *  4. Application Default Credentials (e.g. GOOGLE_APPLICATION_CREDENTIALS)
 */
export const initializeFirebase = () => {
    if (initAttempted) return firebaseInitialized;
    initAttempted = true;

    if (getApps().length > 0) {
        firebaseInitialized = true;
        return true;
    }

    try {
        const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
        const jsonString = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        const projectId = process.env.FIREBASE_PROJECT_ID;
        const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
        const privateKey = process.env.FIREBASE_PRIVATE_KEY;

        let credential = null;

        if (filePath) {
            const resolvedPath = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
            if (fs.existsSync(resolvedPath)) {
                const serviceAccount = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
                credential = cert(serviceAccount);
            } else {
                console.warn(`[Firebase] Service account file not found at: ${resolvedPath}`);
            }
        } else if (jsonString) {
            let parsed;
            try {
                parsed = JSON.parse(jsonString);
            } catch {
                const decoded = Buffer.from(jsonString, "base64").toString("utf8");
                parsed = JSON.parse(decoded);
            }
            credential = cert(parsed);
        } else if (projectId && clientEmail && privateKey) {
            let formattedKey = String(privateKey).trim();
            if ((formattedKey.startsWith('"') && formattedKey.endsWith('"')) ||
                (formattedKey.startsWith("'") && formattedKey.endsWith("'"))) {
                formattedKey = formattedKey.slice(1, -1);
            }
            formattedKey = formattedKey.replace(/\\n/g, "\n");
            credential = cert({
                projectId: String(projectId).trim(),
                clientEmail: String(clientEmail).trim(),
                privateKey: formattedKey,
            });
        } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
            credential = applicationDefault();
        }

        if (credential) {
            initializeApp({ credential });
            firebaseInitialized = true;
            console.log("[Firebase] Firebase Admin SDK initialized successfully");
            return true;
        }

        console.info("[Firebase] Credentials not configured in .env. Push notifications are in simulated/mock mode.");
        return false;
    } catch (error) {
        console.error("[Firebase] Failed to initialize Firebase Admin SDK:", error.message);
        firebaseInitialized = false;
        return false;
    }
};

/**
 * Fetch all registered push tokens for a specific service partner (by service_center_id)
 */
export const getPartnerDeviceTokens = async (serviceCenterId) => {
    const result = await pool.query(
        `SELECT 
            sc.service_center_id AS "serviceCenterId",
            sc.service_center_name AS "serviceCenterName",
            sc.user_id AS "partnerUserId",
            d.device_id AS "deviceId",
            d.push_token AS "pushToken",
            d.device_type AS "deviceType"
         FROM service_centers sc
         JOIN user_device_details d ON d.user_id = sc.user_id
         WHERE sc.service_center_id = $1
           AND d.push_token IS NOT NULL
           AND d.notifications_enabled = TRUE
           AND d.is_active = TRUE`,
        [serviceCenterId]
    );
    return result.rows;
};

/**
 * Fetch all registered push tokens for a user (customer)
 */
export const getUserDeviceTokens = async (userId) => {
    const result = await pool.query(
        `SELECT 
            device_id AS "deviceId",
            push_token AS "pushToken",
            device_type AS "deviceType"
         FROM user_device_details
         WHERE user_id = $1
           AND push_token IS NOT NULL
           AND notifications_enabled = TRUE
           AND is_active = TRUE`,
        [userId]
    );
    return result.rows;
};

/**
 * Deactivate invalid or expired push tokens in the database
 */
export const deactivateStaleTokens = async (tokens) => {
    if (!tokens || tokens.length === 0) return;
    try {
        await pool.query(
            `UPDATE user_device_details 
             SET is_active = FALSE, push_token = NULL, updated_at = CURRENT_TIMESTAMP
             WHERE push_token = ANY($1::text[])`,
            [tokens]
        );
        console.log(`[Firebase] Deactivated ${tokens.length} stale/invalid push token(s)`);
    } catch (err) {
        console.error("[Firebase] Error deactivating stale tokens:", err.message);
    }
};

/**
 * Send multicast notification to an array of FCM registration tokens.
 * Uses official Firebase Admin SDK FCM HTTP v1 multicast API.
 * 
 * @param {Object} options
 * @param {string[]} options.tokens - Array of FCM registration tokens
 * @param {string} options.title - Notification title
 * @param {string} options.body - Notification body
 * @param {Object} [options.data] - Key-value payload
 * @returns {Promise<Object>} Dispatch results
 */
export const sendMulticastNotification = async ({ tokens, title, body, data = {} }) => {
    if (!tokens || tokens.length === 0) {
        return { success: true, deliveredCount: 0, failedCount: 0, message: "No tokens provided" };
    }

    const isReady = initializeFirebase();
    if (!isReady) {
        console.info(`[Firebase SIMULATED] Title: "${title}", Body: "${body}", Recipients: ${tokens.length} token(s)`);
        return {
            success: true,
            simulated: true,
            deliveredCount: tokens.length,
            failedCount: 0,
            message: "Notification simulated (Firebase credentials not configured in .env)",
        };
    }

    // Convert all data values to strings (FCM requirement)
    const stringData = {};
    for (const [key, val] of Object.entries(data)) {
        stringData[key] = val == null ? "" : (typeof val === "object" ? JSON.stringify(val) : String(val));
    }

    const message = {
        tokens,
        notification: {
            title,
            body,
        },
        data: stringData,
        android: {
            priority: "high",
            notification: {
                channelId: "booking_updates",
                sound: "default",
                priority: "high",
                defaultSound: true,
            },
        },
        apns: {
            payload: {
                aps: {
                    sound: "default",
                    badge: 1,
                },
            },
        },
    };

    try {
        const response = await getMessaging().sendEachForMulticast(message);
        const staleTokens = [];

        response.responses.forEach((resp, idx) => {
            if (!resp.success) {
                const errorCode = resp.error?.code;
                if (
                    errorCode === "messaging/registration-token-not-registered" ||
                    errorCode === "messaging/invalid-registration-token"
                ) {
                    staleTokens.push(tokens[idx]);
                }
            }
        });

        if (staleTokens.length > 0) {
            await deactivateStaleTokens(staleTokens);
        }

        return {
            success: true,
            deliveredCount: response.successCount,
            failedCount: response.failureCount,
            totalCount: tokens.length,
        };
    } catch (error) {
        console.error("[Firebase] Error sending multicast push notification:", error);
        return {
            success: false,
            error: error.message,
        };
    }
};

/**
 * Sends push notification to a user's registered active devices (Android and iOS).
 * 
 * @param {Object} options
 * @param {number} options.userId - Customer user ID
 * @param {string} options.title - Notification title
 * @param {string} options.body - Notification body text
 * @param {Object} options.data - Additional key-value payload
 * @returns {Promise<Object>} Summary of dispatch results
 */
export const sendFcmNotificationToUser = async ({ userId, title, body, data = {} }) => {
    if (!userId) {
        return { success: false, message: "userId is required for notification" };
    }

    try {
        const userDevices = await getUserDeviceTokens(userId);
        if (!userDevices.length) {
            console.log(`[FCM] No active registered push tokens found for user_id=${userId}. Notification queued.`);
            return {
                success: true,
                devicesCount: 0,
                deliveredCount: 0,
                message: "No active push devices registered for user",
                payload: { title, body, data },
            };
        }

        const tokens = userDevices.map((d) => d.pushToken);
        const result = await sendMulticastNotification({
            tokens,
            title,
            body,
            data,
        });

        return {
            success: result.success,
            devicesCount: userDevices.length,
            deliveredCount: result.deliveredCount,
            failedCount: result.failedCount,
            payload: { title, body, data },
        };
    } catch (err) {
        console.error(`[FCM Error] Failed sending push notification to user ${userId}:`, err);
        return {
            success: false,
            error: err.message,
        };
    }
};

/**
 * Sends push notification to a service partner's active registered devices.
 * 
 * @param {Object} options
 * @param {number|string} options.serviceCenterId
 * @param {string} options.title
 * @param {string} options.body
 * @param {Object} options.data
 * @returns {Promise<Object>}
 */
export const sendFcmNotificationToPartner = async ({ serviceCenterId, title, body, data = {} }) => {
    if (!serviceCenterId) return { success: false, message: "serviceCenterId is required" };
    try {
        const partnerDevices = await getPartnerDeviceTokens(serviceCenterId);
        if (!partnerDevices.length) {
            console.info(`[FCM] No active device tokens found for Service Center #${serviceCenterId}`);
            return { success: true, devicesCount: 0, deliveredCount: 0, message: "Partner has no active device registered" };
        }

        const tokens = partnerDevices.map((d) => d.pushToken);
        const result = await sendMulticastNotification({
            tokens,
            title,
            body,
            data,
        });

        return {
            success: result.success,
            devicesCount: partnerDevices.length,
            deliveredCount: result.deliveredCount,
            failedCount: result.failedCount,
            payload: { title, body, data },
        };
    } catch (err) {
        console.error(`[FCM Error] Failed sending push notification to partner center ${serviceCenterId}:`, err);
        return { success: false, error: err.message };
    }
};

export default {
    initializeFirebase,
    sendMulticastNotification,
    sendFcmNotificationToUser,
    sendFcmNotificationToPartner,
    getUserDeviceTokens,
    getPartnerDeviceTokens,
    deactivateStaleTokens,
};
