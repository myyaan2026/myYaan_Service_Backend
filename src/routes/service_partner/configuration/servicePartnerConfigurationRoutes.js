import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import { getMyServiceConfiguration, updateMyServiceConfiguration } from "../../../controller/service_partner/configuration/servicePartnerConfigurationController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/service-configuration", ...partnerOnly, getMyServiceConfiguration);
router.put("/service-partners/service-configuration", ...partnerOnly, updateMyServiceConfiguration);

export default router;
