export const DISPATCH_QUEUE_NAME = "tomato-dispatch";

export const DISPATCH_JOBS = {
    DISPATCH_ORDER: "dispatch-order",
    EXPIRE_OFFER: "expire-offer"
} as const;
export const DISPATCH_CONFIG = {
    RADIUS_KM: Number(
        process.env.DISPATCH_RADIUS_KM ?? 5
    ),

    OFFER_TIMEOUT_SECONDS: Number(
        process.env.OFFER_TIMEOUT_SECONDS ?? 30
    ),

    RETRY_DELAY_MS: 5000,
    WORKER_CONCURRENCY: 20
} as const;