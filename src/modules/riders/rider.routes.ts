import { Router } from "express";
import { RiderController } from "./rider.controller.js";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { authorize } from "../../middlewares/role.middleware.js";

const router = Router()
const riderController = new RiderController()

router.post("/:id/location", authenticate, authorize("RIDER"), riderController.updateLocation);
router.get(
    "/:id/offers",
    authenticate,
    authorize("RIDER"),
    riderController.getOffers
);

router.post(
    "/:id/offers/:offerId/accept",
    authenticate,
    authorize("RIDER"),
    riderController.acceptOffer
);

export default router;