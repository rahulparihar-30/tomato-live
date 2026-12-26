import "dotenv/config";

import app from "./app.js";
import prisma from "./database/prisma.js";
import redis from "./config/redis.js";

import { outboxWorker } from "./workers/outbox.worker.js";
import { dispatchQueue } from "./queues/dispatch.queue.js";
import { bullmqConnection } from "./config/bullmq.js";
import { dispatchWorker, startDispatchWorker } from "./workers/dispatch.worker.js";

import {
    dispatchRecoveryWorker
} from "./workers/dispatch-recovery.worker.js";

import {
    redisPublisher,
    redisSubscriber
} from "./config/redis.pubsub.js";

import {
    trackingConnectionsService
} from "./modules/tracking/tracking-connection.service.js";

const PORT = Number(process.env.PORT ?? 5000);

// Start server
const server = app.listen(PORT, () => {

    console.log(`Server running on port ${PORT}`);

    startDispatchWorker();

    outboxWorker.start();

    dispatchRecoveryWorker.start();
});


let shuttingDown = false;

async function shutdown(signal: string) {

    if (shuttingDown) return;

    shuttingDown = true;

    console.log(
        `[Server] Received ${signal}. Shutting down...`
    );

    // Prevent shutdown from hanging indefinitely.
    const forceShutdown = setTimeout(() => {

        console.error(
            "[Server] Graceful shutdown timed out"
        );

        process.exit(1);

    }, 15000);

    forceShutdown.unref();

    try {

        // 1. Stop accepting new HTTP requests.
        const serverClosed = new Promise<void>(
            (resolve, reject) => {

                server.close(error => {

                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                });
            }
        );

        // 2. Close all active SSE connections.
        await trackingConnectionsService.closeAll();

        // 3. Stop background publishers.
        await dispatchRecoveryWorker.stop();

        await outboxWorker.stop();

        // 4. Wait for remaining HTTP requests.
        await serverClosed;

        // 5. Stop dispatch worker.
        await dispatchWorker.close();

        // 6. Close BullMQ resources.
        await dispatchQueue.close();

        await bullmqConnection.quit();

        // 7. Close tracking Redis connections.
        await redisSubscriber.quit();

        await redisPublisher.quit();

        // 8. Close main Redis connection.
        await redis.quit();

        // 9. Disconnect PostgreSQL.
        await prisma.$disconnect();

        clearTimeout(forceShutdown);

        console.log(
            "[Server] Graceful shutdown completed"
        );

        process.exit(0);

    } catch (error) {

        clearTimeout(forceShutdown);

        console.error(
            "[Server] Shutdown failed",
            error
        );

        process.exit(1);
    }
}

process.once("SIGINT", () => {
    void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
});
