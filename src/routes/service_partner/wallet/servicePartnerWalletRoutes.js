import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import {
    getWallet,
    getWalletTransactions,
    triggerManualSettlement,
    triggerMidnightSettlementCron,
} from "../../../controller/service_partner/wallet/servicePartnerWalletController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

// Automated Midnight Settlement endpoint (for Vercel Cron or external schedulers)
router.get("/cron/midnight-settlement", triggerMidnightSettlementCron);
router.post("/cron/midnight-settlement", triggerMidnightSettlementCron);

router.get("/service-partners/wallet", ...partnerOnly, getWallet);
router.get("/service-partners/wallet/transactions", ...partnerOnly, getWalletTransactions);
router.post("/service-partners/wallet/settle-now", ...partnerOnly, triggerManualSettlement);

export default router;
