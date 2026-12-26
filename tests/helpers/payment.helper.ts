
import {
    createHmac,
    randomUUID
} from "node:crypto";

import { api } from "./api.helper.js";


const WEBHOOK_SECRET =
    process.env.PAYMENT_WEBHOOK_SECRET ||
    "whsec_aiopen_r2_test";


export function generateSignature(

    rawBody: string,

    timestamp = Math.floor(Date.now() / 1000),

    secret = WEBHOOK_SECRET

): string {

    const signature = createHmac(
        "sha256",
        secret
    )
        .update(`${timestamp}.${rawBody}`)
        .digest("hex");

    return `t=${timestamp},v1=${signature}`;
}


export function sendPaymentWebhook(

    orderId: string,

    amount = 456,

    eventId: string = randomUUID(),

    type = "payment.succeeded"

) {

    const rawBody = JSON.stringify({

        id: eventId,

        type,

        data: {
            order_id: orderId,
            amount
        }
    });

    const signature =
        generateSignature(rawBody);

    return api

        .post("/api/payments/webhook")

        .set("Content-Type", "application/json")

        .set("X-Signature", signature)

        .send(rawBody);
}
