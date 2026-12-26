import { Router } from "express";
import { RiderController } from "./rider.controller.js";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { authorize } from "../../middlewares/role.middleware.js";

const router = Router()
const riderController = new RiderController()

router.post("/:id/location", authenticate, authorize("RIDER"), riderController.updateLocation);

export default router;
