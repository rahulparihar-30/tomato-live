
import { z } from "zod";

import { PAYMENT_EVENTS } from "./payment.constants.js";


export const paymentWebhookSchema = z.object({

    id: z.string()
        .trim()
        .min(1)
        .max(255),

    type: z.enum([
        PAYMENT_EVENTS.SUCCEEDED,
        PAYMENT_EVENTS.FAILED,
        PAYMENT_EVENTS.REFUNDED
    ]),

    data: z.object({

        order_id: z.string().uuid(),

        amount: z.number()
            .positive()
            .max(9999999999.99)
            .multipleOf(0.01)

    }).strict()

}).strict();


export type PaymentWebhookInput =
    z.infer<typeof paymentWebhookSchema>;
