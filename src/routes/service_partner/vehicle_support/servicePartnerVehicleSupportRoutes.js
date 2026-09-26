import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import { getMyVehicleSupport, listVehicleCompanies, updateMyVehicleSupport } from "../../../controller/service_partner/vehicle_support/servicePartnerVehicleSupportController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/vehicle-companies", ...partnerOnly, listVehicleCompanies);
router.get("/service-partners/service-vehicle-support", ...partnerOnly, getMyVehicleSupport);
router.put("/service-partners/service-vehicle-support", ...partnerOnly, updateMyVehicleSupport);

export default router;
