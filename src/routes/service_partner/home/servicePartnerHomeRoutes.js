import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import { getPartnerHomeServices } from "../../../controller/service_partner/home/servicePartnerHomeController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/home/services", ...partnerOnly, getPartnerHomeServices);
router.get("/service-partners/home", ...partnerOnly, getPartnerHomeServices);
router.get("/home/services", ...partnerOnly, getPartnerHomeServices);

export default router;

