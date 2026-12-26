
import prisma from "../database/prisma.js";

import {
    enqueueDispatch
} from "../queues/dispatch.queue.js";

import type {
    OutboxEvent
} from "../generated/prisma/client.js";


export class OutboxWorker {

    private readonly POLL_INTERVAL_MS = 1000;

    private readonly BATCH_SIZE = 100;

    private readonly MAX_ATTEMPTS = 10;

    private timer: ReturnType<typeof setInterval> | null = null;

    private running = false;

    private currentRun: Promise<void> | null = null;


    // ==========================================
    // 1. START WORKER
    // ==========================================

    start(): void {

        if (this.timer) {
            return;
        }

        console.log("[Outbox] Worker started");

        this.timer = setInterval(() => {
            this.tick();
        }, this.POLL_INTERVAL_MS);

        // Process existing events immediately
        this.tick();
    }


    // ==========================================
    // 2. STOP WORKER
    // ==========================================

    async stop(): Promise<void> {

        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }

        // Wait for current processing to finish
        if (this.currentRun) {
            await this.currentRun;
        }

        console.log("[Outbox] Worker stopped");
    }


    // ==========================================
    // 3. PREVENT OVERLAPPING POLLS
    // ==========================================

    private tick(): void {

        if (this.running) {
            return;
        }

        this.running = true;

        this.currentRun = this.processBatch()
            .catch((error) => {
                console.error(
                    "[Outbox] Batch processing failed:",
                    error
                );
            })
            .finally(() => {
                this.running = false;
                this.currentRun = null;
            });
    }


    // ==========================================
    // 4. FETCH PENDING EVENTS
    // ==========================================

    private async processBatch(): Promise<void> {

        const events = await prisma.outboxEvent.findMany({
            where: {
                status: "PENDING",

                // Refund requests are acknowledged by payment.refunded callbacks.
                eventType: "ORDER_READY",

                availableAt: {
                    lte: new Date()
                }
            },

            orderBy: {
                createdAt: "asc"
            },

            take: this.BATCH_SIZE
        });

        if (events.length === 0) {
            return;
        }

        // Process in smaller concurrent groups
        const concurrency = 10;

        for (
            let i = 0;
            i < events.length;
            i += concurrency
        ) {

            const batch = events.slice(
                i,
                i + concurrency
            );

            await Promise.allSettled(
                batch.map((event) =>
                    this.processEvent(event)
                )
            );
        }
    }


    // ==========================================
    // 5. PROCESS INDIVIDUAL EVENT
    // ==========================================

    private async processEvent(
        event: OutboxEvent
    ): Promise<void> {

        try {

            switch (event.eventType) {

                case "ORDER_READY":

                    await enqueueDispatch(
                        event.aggregateId,
                        event.id
                    );

                    break;

                default:

                    throw new Error(
                        `Unsupported event: ${event.eventType}`
                    );
            }

            // Mark processed only after publishing
            await prisma.outboxEvent.updateMany({
                where: {
                    id: event.id,
                    status: "PENDING"
                },

                data: {
                    status: "PROCESSED",
                    processedAt: new Date(),
                    attempts: {
                        increment: 1
                    },
                    lastError: null
                }
            });

            console.log(
                `[Outbox] Processed event ${event.id}`
            );

        } catch (error) {

            await this.handleFailure(
                event,
                error
            );
        }
    }


    // ==========================================
    // 6. RETRY FAILED EVENTS
    // ==========================================

    private async handleFailure(
        event: OutboxEvent,
        error: unknown
    ): Promise<void> {

        const attempts = event.attempts + 1;

        const message = error instanceof Error
            ? error.message
            : String(error);

        const exhausted = attempts >= this.MAX_ATTEMPTS;

        // Exponential backoff capped at 60 seconds
        const retryDelay = Math.min(
            1000 * Math.pow(2, attempts - 1),
            60000
        );

        await prisma.outboxEvent.updateMany({
            where: {
                id: event.id,
                status: "PENDING",
                attempts: event.attempts
            },

            data: {
                status: exhausted
                    ? "FAILED"
                    : "PENDING",

                attempts: {
                    increment: 1
                },

                lastError: message,

                availableAt: new Date(
                    Date.now() + retryDelay
                )
            }
        });

        console.error(
            `[Outbox] Event ${event.id} failed`,
            {
                attempts,
                exhausted,
                error: message
            }
        );
    }
}


export const outboxWorker = new OutboxWorker();
