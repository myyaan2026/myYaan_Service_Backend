import express from "express";
import {
    getMyTimingSlots,
    updateMyTimingSlots,
} from "../../../controller/service_partner/timing_slots/servicePartnerTimingSlotsController.js";
import { authenticate, requireRole } from "../../../middlewares/auth.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/timing-slots", ...partnerOnly, getMyTimingSlots);
router.put("/service-partners/timing-slots", ...partnerOnly, updateMyTimingSlots);
router.post("/service-partners/timing-slots", ...partnerOnly, updateMyTimingSlots);

export default router;
