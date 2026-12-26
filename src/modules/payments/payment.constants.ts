
export const PAYMENT_EVENTS = {

    SUCCEEDED: "payment.succeeded",

    FAILED: "payment.failed",

    REFUNDED: "payment.refunded"

} as const;


export const PAYMENT_CONFIG = {

    SIGNATURE_TOLERANCE_SECONDS: Number(
        process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS ?? process.env.WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS ?? 300
    ),

    MAX_WEBHOOK_BODY_SIZE: "64kb"

} as const;
