import pool from "../config/db.js";

/**
 * Sends push notification to a user's registered active devices (Android and iOS).
 * Formats standard FCM notification structure.
 * 
 * @param {Object} options
 * @param {number} options.userId - Customer user ID
 * @param {string} options.title - Notification title
 * @param {string} options.body - Notification body text
 * @param {Object} options.data - Additional key-value payload (e.g. bookingId, dueAmount, type)
 * @returns {Promise<Object>} Summary of dispatch results
 */
export const sendFcmNotificationToUser = async ({ userId, title, body, data = {} }) => {
    if (!userId) {
        return { success: false, message: "userId is required for notification" };
    }

    try {
        const devicesResult = await pool.query(
            `SELECT device_id, device_type, push_token, push_provider, app_version
             FROM user_device_details
             WHERE user_id = $1
               AND is_active = TRUE
               AND notifications_enabled = TRUE
               AND push_token IS NOT NULL`,
            [userId]
        );

        const devices = devicesResult.rows;
        if (!devices.length) {
            console.log(`[FCM] No active registered push tokens found for user_id=${userId}. Notification queued/logged.`);
            return {
                success: true,
                devicesCount: 0,
                message: "No active push devices registered for user",
                payload: { title, body, data },
            };
        }

        // Stringify all data payload values for strict FCM compliance
        const formattedData = {};
        for (const [key, val] of Object.entries(data)) {
            formattedData[key] = typeof val === "object" ? JSON.stringify(val) : String(val ?? "");
        }

        const dispatchResults = [];

        for (const device of devices) {
            const fcmPayload = {
                to: device.push_token,
                notification: {
                    title,
                    body,
                    sound: "default",
                    badge: 1,
                },
                data: formattedData,
                android: {
                    priority: "high",
                    notification: {
                        channel_id: "service_bookings",
                        sound: "default",
                        default_sound: true,
                    },
                },
                apns: {
                    payload: {
                        aps: {
                            alert: { title, body },
                            sound: "default",
                            badge: 1,
                        },
                    },
                },
            };

            // If an FCM server key is configured in env, we can send via FCM HTTP v1 / legacy endpoint
            if (process.env.FCM_SERVER_KEY) {
                try {
                    const response = await fetch("https://fcm.googleapis.com/fcm/send", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `key=${process.env.FCM_SERVER_KEY}`,
                        },
                        body: JSON.stringify(fcmPayload),
                    });
                    const resJson = await response.json();
                    dispatchResults.push({
                        deviceId: device.device_id,
                        deviceType: device.device_type,
                        status: response.ok ? "DELIVERED" : "FAILED",
                        response: resJson,
                    });
                } catch (fetchErr) {
                    dispatchResults.push({
                        deviceId: device.device_id,
                        deviceType: device.device_type,
                        status: "NETWORK_ERROR",
                        error: fetchErr.message,
                    });
                }
            } else {
                // In local/dev environment without FCM_SERVER_KEY, log formatted payload
                console.log(`[FCM Mock Dispatch] To ${device.device_type} token ${device.push_token.substring(0, 16)}... :`, {
                    title,
                    body,
                    data: formattedData,
                });
                dispatchResults.push({
                    deviceId: device.device_id,
                    deviceType: device.device_type,
                    status: "DISPATCHED_SIMULATED",
                    pushToken: device.push_token,
                });
            }
        }

        return {
            success: true,
            devicesCount: devices.length,
            dispatches: dispatchResults,
            payload: { title, body, data: formattedData },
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
        const scRes = await pool.query(
            "SELECT user_id FROM service_centers WHERE service_center_id = $1",
            [serviceCenterId]
        );
        if (!scRes.rowCount) {
            return { success: false, message: `Service center #${serviceCenterId} not found` };
        }
        const partnerUserId = scRes.rows[0].user_id;
        return await sendFcmNotificationToUser({
            userId: partnerUserId,
            title,
            body,
            data,
        });
    } catch (err) {
        console.error(`[FCM Error] Failed sending push notification to partner center ${serviceCenterId}:`, err);
        return { success: false, error: err.message };
    }
};

