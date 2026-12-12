import crypto from "node:crypto";

/**
 * Generates a Dynamic UPI QR Code for booking payment via Razorpay.
 * If Razorpay API keys are not present in .env, falls back to a standard
 * formatted UPI QR code image and deep link.
 * 
 * @param {Object} options
 * @param {number|string} options.bookingId
 * @param {string} options.bookingNumber
 * @param {number} options.amount - In Rupees (e.g. 450.00)
 * @param {number|string} options.serviceCenterId
 * @returns {Promise<Object>} QR code details with image_url and upi_url
 */
export const createDynamicUpiQrCode = async ({
    bookingId,
    bookingNumber,
    amount,
    serviceCenterId,
}) => {
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
        throw new Error("Amount must be greater than zero for QR code generation");
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (keyId && keySecret) {
        try {
            const authHeader = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
            const response = await fetch("https://api.razorpay.com/v1/payments/qr_codes", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: authHeader,
                },
                body: JSON.stringify({
                    type: "upi_qr",
                    name: "MyYaan Auto Service",
                    usage: "single_use",
                    fixed_amount: true,
                    payment_amount: Math.round(numAmount * 100), // Razorpay accepts paise
                    description: `Payment for booking ${bookingNumber}`,
                    notes: {
                        bookingId: String(bookingId),
                        bookingNumber: String(bookingNumber),
                        serviceCenterId: String(serviceCenterId),
                    },
                }),
            });

            const data = await response.json();
            if (response.ok && data.id) {
                return {
                    qrCodeId: data.id,
                    imageUrl: data.image_url,
                    shortUrl: data.short_url || null,
                    amount: numAmount,
                    status: data.status,
                    provider: "RAZORPAY",
                };
            }
            console.warn("[Razorpay] QR code generation failed on API, falling back to dynamic UPI string:", data);
        } catch (apiErr) {
            console.error("[Razorpay] Network error calling Razorpay API:", apiErr.message);
        }
    }

    // Dynamic UPI QR Fallback (Standard NPCI UPI Spec)
    // Allows immediate scanning via Google Pay, PhonePe, Paytm, BHIM, CRED, etc.
    const merchantVpa = process.env.UPI_MERCHANT_VPA || "myyaan.services@razorpay";
    const merchantName = process.env.UPI_MERCHANT_NAME || "MyYaan Services";
    const upiUrl = `upi://pay?pa=${encodeURIComponent(merchantVpa)}&pn=${encodeURIComponent(merchantName)}&am=${numAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Booking-${bookingNumber}`)}`;
    const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(upiUrl)}`;

    return {
        qrCodeId: `qr_sim_${bookingId}_${Date.now()}`,
        imageUrl: qrImageUrl,
        upiUrl,
        amount: numAmount,
        status: "ACTIVE",
        provider: "UPI_DYNAMIC_FALLBACK",
    };
};

/**
 * Fetches payments received for a Razorpay QR code (used as a polling fallback if webhook is delayed).
 */
export const fetchRazorpayQrCodePayments = async (qrCodeId) => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret || !qrCodeId || String(qrCodeId).startsWith("qr_sim_")) {
        return [];
    }

    try {
        const authHeader = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
        const response = await fetch(`https://api.razorpay.com/v1/payments/qr_codes/${encodeURIComponent(qrCodeId)}/payments`, {
            method: "GET",
            headers: { Authorization: authHeader },
        });
        const data = await response.json();
        if (response.ok && Array.isArray(data.items)) {
            return data.items;
        }
    } catch (err) {
        console.error("[Razorpay] Error fetching QR code payments:", err.message);
    }
    return [];
};

/**
 * Validates webhook signatures sent by Razorpay.
 */
export const verifyRazorpayWebhookSignature = (rawPayload, signature, webhookSecret) => {
    if (!signature || !webhookSecret) return false;
    const expectedSignature = crypto
        .createHmac("sha256", webhookSecret)
        .update(rawPayload)
        .digest("hex");
    return expectedSignature === signature;
};

