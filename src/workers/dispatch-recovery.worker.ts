import prisma from "../database/prisma.js";

import {
    enqueueDispatch,
    enqueueOfferExpiration
} from "../queues/dispatch.queue.js";


class DispatchRecoveryWorker {

    private timer: ReturnType<typeof setInterval> | null = null;

    private currentRun: Promise<void> | null = null;

    private readonly INTERVAL_MS = 10000;

    start(): void {

        if (this.timer) return;

        console.log("[Dispatch Recovery] Started");

        this.timer = setInterval(() => {
            this.tick();
        }, this.INTERVAL_MS);

        this.tick();
    }

    async stop(): Promise<void> {

        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }

        if (this.currentRun) {
            await this.currentRun;
        }

        console.log("[Dispatch Recovery] Stopped");
    }

    private tick(): void {

        if (this.currentRun) return;

        this.currentRun = this.recover()
            .catch(error => {
                console.error(
                    "[Dispatch Recovery] Error:",
                    error
                );
            })
            .finally(() => {
                this.currentRun = null;
            });
    }

    private async recover(): Promise<void> {

        // Time bucket prevents excessive duplicate jobs
        const bucket = Math.floor(
            Date.now() / this.INTERVAL_MS
        );

        // 1. Recover pending offers
        const expiredOffers =
            await prisma.dispatchOffer.findMany({
                where: {
                    status: "PENDING",
                    expiresAt: {
                        lte: new Date()
                    }
                },
                select: {
                    id: true,
                    orderId: true
                },
                orderBy: {
                    expiresAt: "asc"
                },
                take: 100
            });

        // Use a recovery-specific job ID because
        // the original expiration job may have failed.
        for (const offer of expiredOffers) {

            await enqueueOfferExpiration(
                offer.orderId,
                offer.id,
                new Date(),
                `recovery-${bucket}`
            );
        }

        // 2. Recover READY orders without an offer
        const orders = await prisma.order.findMany({
            where: {
                status: "READY",
                riderId: null,

                offers: {
                    none: {
                        status: "PENDING"
                    }
                }
            },
            select: {
                id: true
            },
            orderBy: {
                updatedAt: "asc"
            },
            take: 100
        });

        for (const order of orders) {

            await enqueueDispatch(
                order.id,
                `recovery-${bucket}`
            );
        }
    }
}

export const dispatchRecoveryWorker =
    new DispatchRecoveryWorker();
