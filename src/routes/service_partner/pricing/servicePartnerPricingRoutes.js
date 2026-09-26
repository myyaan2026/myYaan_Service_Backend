import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import { getMyPricingCatalog, getMyServicePricing, updateMyServicePricing } from "../../../controller/service_partner/pricing/servicePartnerPricingController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/pricing/catalog", ...partnerOnly, getMyPricingCatalog);
router.get("/service-partners/pricing", ...partnerOnly, getMyServicePricing);
router.put("/service-partners/pricing", ...partnerOnly, updateMyServicePricing);

export default router;
