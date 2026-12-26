import { Worker } from "bullmq";

import {
    bullmqConnection
} from "../config/bullmq.js";

import {
    DISPATCH_QUEUE_NAME,
    DISPATCH_JOBS,
    DISPATCH_CONFIG
} from "../modules/dispatch/dispatch.constants.js";

import type { DispatchJobData } from "../modules/dispatch/dispatch.types.js";

import {
    dispatchService
} from "../modules/dispatch/dispatch.service.js";


export const dispatchWorker = new Worker<DispatchJobData>(

    DISPATCH_QUEUE_NAME,


    async job => {

        switch (job.name) {

            case DISPATCH_JOBS.DISPATCH_ORDER:

                await dispatchService.dispatchOrder(
                    job.data.orderId
                );

                break;

            case DISPATCH_JOBS.EXPIRE_OFFER:

                if (!("offerId" in job.data)) {
                    throw new Error(
                        "Missing offerId in expiration job"
                    );
                }

                await dispatchService.expireOffer(
                    job.data.orderId,
                    job.data.offerId
                );

                break;

            default:

                throw new Error(
                    `Unknown dispatch job: ${job.name}`
                );
        }
    }
    ,

    {
        connection: bullmqConnection,

        concurrency:
            DISPATCH_CONFIG.WORKER_CONCURRENCY,

        autorun: false
    }
);


dispatchWorker.on("completed", job => {

    console.log(
        `[Dispatch Worker] Job ${job.id} completed`
    );
});


dispatchWorker.on("failed", (job, error) => {

    console.error(
        `[Dispatch Worker] Job ${job?.id} failed`,
        error.message
    );
});


dispatchWorker.on("error", error => {

    console.error(
        "[Dispatch Worker] Error:",
        error
    );
});


export function startDispatchWorker(): void {

    if (dispatchWorker.isRunning()) {
        return;
    }

    console.log("[Dispatch Worker] Started");

    void dispatchWorker.run().catch(error => {

        console.error(
            "[Dispatch Worker] Execution failed:",
            error
        );
    });
}
