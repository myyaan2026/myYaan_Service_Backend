import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import pool from "./config/db.js";

import deviceRoutes from "./routes/deviceRoutes.js";
import systemRoutes from "./routes/systemRoutes.js";
import servicePartnerRoutes from "./routes/service_partner/servicePartnerRoutes.js";
import servicePartnerProfileRoutes from "./routes/profile/service_partner_profile/servicePartnerProfileRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import userVehicleRoutes from "./routes/vehicle/userVehicleRoutes.js";
import servicePartnerPricingRoutes from "./routes/service_partner/pricing/servicePartnerPricingRoutes.js";
import servicePartnerConfigurationRoutes from "./routes/service_partner/configuration/servicePartnerConfigurationRoutes.js";
import servicePartnerVehicleSupportRoutes from "./routes/service_partner/vehicle_support/servicePartnerVehicleSupportRoutes.js";
import servicePartnerHomeRoutes from "./routes/service_partner/home/servicePartnerHomeRoutes.js";
import servicePartnerTimingSlotsRoutes from "./routes/service_partner/timing_slots/servicePartnerTimingSlotsRoutes.js";
import servicePartnerBookingRoutes from "./routes/service_partner/booking/servicePartnerBookingRoutes.js";
import servicePartnerBankDetailsRoutes from "./routes/service_partner/bank_details/servicePartnerBankDetailsRoutes.js";
import servicePartnerWalletRoutes from "./routes/service_partner/wallet/servicePartnerWalletRoutes.js";
import paymentRoutes from "./routes/payment/paymentRoutes.js";
import mediaRoutes from "./routes/media/mediaRoutes.js";
import { startMidnightSettlementCron } from "./cron/midnightSettlementCron.js";
import errorHandling from "./middlewares/errorHandler.js";

dotenv.config();

const app = express();
//const port = process.env.PORT || 3001;

// Middlewares
app.use(express.json({
    limit: "50mb",
    verify: (req, _res, buf) => {
        req.rawBody = buf.toString("utf8");
    },
}));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use(cors());

//Start automated midnight settlement cron
startMidnightSettlementCron();

//Routes
app.use("/api", userRoutes);
app.use("/api", userVehicleRoutes);
app.use("/api", servicePartnerPricingRoutes);
app.use("/api", servicePartnerConfigurationRoutes);
app.use("/api", servicePartnerVehicleSupportRoutes);
app.use("/api", servicePartnerHomeRoutes);
app.use("/api", servicePartnerTimingSlotsRoutes);
app.use("/api", servicePartnerBookingRoutes);
app.use("/api", servicePartnerBankDetailsRoutes);
app.use("/api", servicePartnerWalletRoutes);
app.use("/api", paymentRoutes);
app.use("/api", mediaRoutes);
app.use("/api", deviceRoutes);
app.use("/", deviceRoutes);
app.use("/api", systemRoutes);
app.use("/api", servicePartnerRoutes);
app.use("/api", servicePartnerProfileRoutes);
app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok", version: "2026.11.01.2" });
});

//Testing Postgres Connection 
app.get("/", async(req, res) => {
    try {
        const result = await pool.query("SELECT current_database()");
        res.send(`The database name is: ${result.rows[0].current_database}`);
    } catch (error) {
        console.error("Database connection failed:", error.message);
        res.status(500).json({ error: "Unable to connect to the database" });
    }
});

// Error handling must be registered after every route.
app.use(errorHandling);

//Server Running
export default app;
