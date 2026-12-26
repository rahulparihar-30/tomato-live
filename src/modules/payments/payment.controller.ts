
import type {
    Request,
    Response,
    NextFunction
} from "express";

import { AppError } from "../../utils/app-error.js";

import {
    paymentWebhookSchema
} from "./payment.validation.js";

import {
    verifyPaymentSignature
} from "./payment.signature.js";

import {
    paymentService
} from "./payment.service.js";


export class PaymentController {

    async webhook(

        req: Request,

        res: Response,

        next: NextFunction

    ): Promise<void> {

        try {

            // 1. Ensure raw request body is available.

            if (!Buffer.isBuffer(req.body)) {

                throw new AppError(
                    400,
                    "INVALID_RAW_BODY",
                    "Webhook requires a raw request body."
                );
            }

            const rawBody: Buffer = req.body;


            // 2. Extract signature header.

            const signature = req.get("X-Signature");


            // 3. Verify signature before parsing JSON.

            verifyPaymentSignature(
                rawBody,
                signature
            );


            // 4. Parse raw JSON.

            let body: unknown;

            try {

                body = JSON.parse(
                    rawBody.toString("utf8")
                );

            } catch {

                throw new AppError(
                    400,
                    "INVALID_JSON",
                    "Webhook body contains invalid JSON."
                );
            }


            // 5. Validate payload.

            const event =
                paymentWebhookSchema.parse(body);


            // 6. Process webhook.

            const result =
                await paymentService.processWebhook(event);


            // 7. Acknowledge webhook.

            res.status(200).json(result);

        } catch (error) {

            next(error);
        }
    }
}


export const paymentController =
    new PaymentController();
