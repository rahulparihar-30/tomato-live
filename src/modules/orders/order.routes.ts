import { Router } from "express";
import { OrderController } from "./order.controller.js";

import { authenticate } from "../../middlewares/auth.middleware.js";
import { authorize } from "../../middlewares/role.middleware.js";

import {
    trackingController
} from "../tracking/tracking.controller.js";

const router = Router()
const orderController = new OrderController();

router.post("/", authenticate, authorize("CUSTOMER"), orderController.createOrder);
router.get("/:id", authenticate, orderController.getOrder)
router.post("/:id/status", authenticate, orderController.updateOrderStatus)
router.get(
    "/:id/track",
    authenticate,
    authorize("CUSTOMER", "ADMIN"),
    trackingController.trackOrder
);
export default router;