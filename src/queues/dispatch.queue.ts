import { Queue } from "bullmq";
import { bullmqConnection } from "../config/bullmq.js";

import { DISPATCH_CONFIG, DISPATCH_QUEUE_NAME, DISPATCH_JOBS } from "../modules/dispatch/dispatch.constants.js";
import { DispatchJobData } from "../modules/dispatch/dispatch.types.js";

export const dispatchQueue = new Queue<DispatchJobData>(
    DISPATCH_QUEUE_NAME,
    {
        connection: bullmqConnection,
        defaultJobOptions: {
            attempts: 5,
            backoff: {
                type: "exponential",
                delay: 1000
            },
            removeOnComplete: {
                age: 3600,
                count: 10000
            },
            removeOnFail: {
                age: 86400,
                count: 10000
            },
        }
    }
)

export async function enqueueDispatch(
    orderId: string,
    triggerId: string,
    delay: number = 0
) {
    return await dispatchQueue.add(
        DISPATCH_JOBS.DISPATCH_ORDER,
        {
            orderId
        },
        {
            jobId: `dispatch-${orderId}-${triggerId}`,
            delay
        }
    )
}

export async function enqueueOfferExpiration(
    orderId: string,
    offerId: string,
    expiresAt: Date,
    triggerId?: string
) {

    const delay = Math.max(
        0,
        expiresAt.getTime() - Date.now()
    );

    return await dispatchQueue.add(
        DISPATCH_JOBS.EXPIRE_OFFER,
        {
            orderId,
            offerId
        },
        {
            jobId: triggerId
                ? `expire-${offerId}-${triggerId}`
                : `expire-${offerId}`,

            delay
        }
    );
}
