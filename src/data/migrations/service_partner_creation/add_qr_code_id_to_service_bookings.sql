-- Store generated Razorpay QR code ID on booking for payment status fallback verification
ALTER TABLE service_bookings
    ADD COLUMN IF NOT EXISTS razorpay_qr_code_id TEXT;
