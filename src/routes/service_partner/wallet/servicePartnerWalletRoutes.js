import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import {
    getWallet,
    getWalletTransactions,
    triggerManualSettlement,
} from "../../../controller/service_partner/wallet/servicePartnerWalletController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/wallet", ...partnerOnly, getWallet);
router.get("/service-partners/wallet/transactions", ...partnerOnly, getWalletTransactions);
router.post("/service-partners/wallet/settle-now", ...partnerOnly, triggerManualSettlement);

export default router;
