
import express, { Router } from "express";

import {
    paymentController
} from "./payment.controller.js";

import {
    PAYMENT_CONFIG
} from "./payment.constants.js";


const router = Router();


router.post(

    "/webhook",

    express.raw({

        type: "application/json",

        limit: PAYMENT_CONFIG.MAX_WEBHOOK_BODY_SIZE,

        inflate: false
    }),

    paymentController.webhook
);


export default router;
