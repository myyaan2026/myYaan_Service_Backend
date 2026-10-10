import express from "express";
import { authenticate, requireRole } from "../../../middlewares/auth.js";
import {
    getBankDetails,
    postBankDetails,
} from "../../../controller/service_partner/bank_details/servicePartnerBankDetailsController.js";

const router = express.Router();
const partnerOnly = [authenticate, requireRole("service_partner")];

router.get("/service-partners/bank-details", ...partnerOnly, getBankDetails);
router.post("/service-partners/bank-details", ...partnerOnly, postBankDetails);

export default router;
