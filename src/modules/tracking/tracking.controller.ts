import type {
    Request,
    Response,
    NextFunction
} from "express";

import { z } from "zod";

import { AppError } from "../../utils/app-error.js";

import { trackingService } from "./tracking.service.js";

import { trackingPubSubService } from "./tracking-pubsub.service.js";

import { TRACKING_CONFIG } from "./tracking.constants.js";

import { etaService } from "./eta.service.js";

import { trackingConnectionsService } from "./tracking-connection.service.js";

import type { TrackingSnapshot } from "./tracking.types.js";


export class TrackingController {

    async trackOrder(
        req: Request,
        res: Response,
        next: NextFunction
    ): Promise<void> {

        let connectionId: string | null = null;

        let cleanupPromise: Promise<void> | undefined;

        let closed = false;

        let heartbeat:
            ReturnType<typeof setInterval> | undefined;

        let unsubscribeRider:
            (() => Promise<void>) | undefined;

        let unsubscribeOrder:
            (() => Promise<void>) | undefined;

        let subscribedRiderId: string | null = null;

        let snapshot: TrackingSnapshot;

        let operations: Promise<void> = Promise.resolve();


        // ==========================================
        // 1. CLEANUP
        // ==========================================

        const cleanup = (): Promise<void> => {

            if (cleanupPromise) {
                return cleanupPromise;
            }

            closed = true;

            if (heartbeat) {

                clearInterval(heartbeat);

                heartbeat = undefined;
            }

            const subscriptions = [
                unsubscribeRider,
                unsubscribeOrder
            ];

            unsubscribeRider = undefined;
            unsubscribeOrder = undefined;

            cleanupPromise = (async () => {

                try {

                    await Promise.allSettled(
                        subscriptions.map(
                            unsubscribe => unsubscribe?.()
                        )
                    );

                } finally {

                    if (connectionId) {

                        trackingConnectionsService.unregister(
                            connectionId
                        );

                        connectionId = null;
                    }
                }

            })();

            return cleanupPromise;
        };


        // ==========================================
        // 2. CLOSE SSE STREAM
        // ==========================================

        const closeStream = (): void => {

            void cleanup();

            if (!res.writableEnded && !res.destroyed) {

                res.end();
            }
        };


        // ==========================================
        // 3. SEND SSE EVENT
        // ==========================================

        const sendEvent = (
            event: string,
            data: unknown
        ): void => {

            if (
                closed ||
                res.writableEnded ||
                res.destroyed
            ) {
                return;
            }

            const writable = res.write(

                `event: ${event}\n` +
                `data: ${JSON.stringify(data)}\n\n`

            );

            // Disconnect slow clients.
            if (!writable) {

                closeStream();
            }
        };


        // ==========================================
        // 4. SERIALIZE ASYNC OPERATIONS
        // ==========================================

        const schedule = (
            operation: () => Promise<void>
        ): void => {

            operations = operations

                .then(async () => {

                    if (!closed) {

                        await operation();
                    }
                })

                .catch(error => {

                    console.error(
                        "[Tracking] Stream error",
                        error
                    );

                    sendEvent("tracking_error", {

                        message: "Tracking unavailable"

                    });

                    closeStream();
                });
        };


        // ==========================================
        // 5. HANDLE CLIENT DISCONNECTION
        // ==========================================

        res.once("close", () => {

            void cleanup();
        });


        try {

            // ======================================
            // 6. AUTHENTICATION AND AUTHORIZATION
            // ======================================

            const actor = req.user;

            if (!actor) {

                throw new AppError(

                    401,

                    "UNAUTHORIZED",

                    "Authentication required."

                );
            }

            const orderId = z.string().uuid().parse(
                req.params.id
            );

            snapshot =
                await trackingService.getTrackingSnapshot(
                    orderId,
                    actor
                );

            if (closed) return;


            // ======================================
            // 7. REGISTER SSE CONNECTION
            // ======================================

            connectionId =
                trackingConnectionsService.register(

                    async () => {

                        const pendingCleanup = cleanup();

                        if (
                            !res.writableEnded &&
                            !res.destroyed
                        ) {

                            res.end(

                                "event: server_shutdown\n" +

                                'data: {"message":"Server restarting"}\n\n'

                            );
                        }

                        await pendingCleanup;
                    }
                );

            if (!connectionId) {

                throw new AppError(

                    503,

                    "SERVER_SHUTTING_DOWN",

                    "Tracking service is temporarily unavailable."

                );
            }


            // ======================================
            // 8. CONFIGURE SSE HEADERS
            // ======================================

            res.status(200);

            res.setHeader(

                "Content-Type",

                "text/event-stream; charset=utf-8"

            );

            res.setHeader(

                "Cache-Control",

                "no-cache, no-transform"

            );

            res.setHeader(

                "Connection",

                "keep-alive"

            );

            res.setHeader(

                "X-Accel-Buffering",

                "no"

            );

            res.flushHeaders();

            res.write("retry: 3000\n\n");


            // ======================================
            // 9. SYNCHRONIZE RIDER SUBSCRIPTION
            // ======================================

            const syncRiderSubscription =
                async (): Promise<void> => {

                    if (closed) return;

                    const riderId = snapshot.riderId;

                    if (riderId === subscribedRiderId) {

                        return;
                    }

                    // Remove previous rider subscription.
                    if (unsubscribeRider) {

                        const unsubscribe = unsubscribeRider;

                        unsubscribeRider = undefined;

                        await unsubscribe();
                    }

                    subscribedRiderId = null;

                    if (!riderId || closed) return;

                    const unsubscribe =
                        await trackingPubSubService
                            .subscribeToRider(

                                riderId,

                                event => {

                                    if (
                                        event.type !==
                                        "RIDER_LOCATION_UPDATED"
                                    ) {
                                        return;
                                    }

                                    schedule(async () => {

                                        if (
                                            event.riderId !==
                                            snapshot.riderId
                                        ) {
                                            return;
                                        }

                                        if (
                                            snapshot.status === "DELIVERED" ||
                                            snapshot.status === "CANCELLED"
                                        ) {
                                            return;
                                        }

                                        const eventTime =
                                            Date.parse(event.timestamp);

                                        // Ignore invalid or older events.
                                        if (
                                            !Number.isFinite(eventTime) ||
                                            eventTime <
                                            Date.parse(snapshot.timestamp)
                                        ) {
                                            return;
                                        }

                                        const riderLocation = {

                                            lat: event.lat,

                                            lng: event.lng
                                        };

                                        // Calculate updated ETA.
                                        const eta =
                                            etaService.calculateETA({

                                                status: snapshot.status,

                                                riderLocation,

                                                restaurantLocation:
                                                    snapshot.restaurantLocation,

                                                deliveryLocation:
                                                    snapshot.deliveryLocation
                                            });

                                        // Update in-memory snapshot.
                                        snapshot = {

                                            ...snapshot,

                                            riderLocation,

                                            riderOnline: true,

                                            distanceKm:
                                                eta?.distanceKm ?? null,

                                            etaMinutes:
                                                eta?.etaMinutes ?? null,

                                            timestamp:
                                                event.timestamp
                                        };

                                        sendEvent(

                                            "location",

                                            snapshot
                                        );
                                    });
                                }
                            );

                    // Handle disconnection during subscription.
                    if (closed) {

                        await unsubscribe();

                        return;
                    }

                    unsubscribeRider = unsubscribe;

                    subscribedRiderId = riderId;
                };


            // ======================================
            // 10. REFRESH AUTHORITATIVE ORDER STATE
            // ======================================

            const refreshSnapshot = async (

                eventName = "snapshot"

            ): Promise<void> => {

                if (closed) return;

                snapshot =
                    await trackingService.getTrackingSnapshot(

                        orderId,

                        actor
                    );

                if (closed) return;

                // Close stream when order is completed.
                if (
                    snapshot.status === "DELIVERED" ||
                    snapshot.status === "CANCELLED"
                ) {

                    sendEvent(eventName, snapshot);

                    closeStream();

                    return;
                }

                await syncRiderSubscription();

                if (closed) return;

                sendEvent(eventName, snapshot);
            };


            // ======================================
            // 11. SUBSCRIBE TO ORDER EVENTS
            // ======================================

            const orderSubscription =
                await trackingPubSubService
                    .subscribeToOrder(

                        orderId,

                        event => {

                            if (
                                event.type === "ORDER_ASSIGNED" ||
                                event.type === "ORDER_STATUS_UPDATED"
                            ) {

                                schedule(async () => {

                                    await refreshSnapshot(
                                        "status"
                                    );
                                });
                            }
                        }
                    );

            // Handle disconnection during subscription.
            if (closed) {

                await orderSubscription();

                return;
            }

            unsubscribeOrder = orderSubscription;


            // ======================================
            // 12. SEND INITIAL TRACKING SNAPSHOT
            // ======================================

            schedule(async () => {

                await refreshSnapshot();
            });


            // ======================================
            // 13. HEARTBEAT AND STATE RECONCILIATION
            // ======================================

            heartbeat = setInterval(() => {

                if (
                    closed ||
                    res.writableEnded ||
                    res.destroyed
                ) {
                    return;
                }

                const writable = res.write(

                    ": heartbeat\n\n"

                );

                if (!writable) {

                    closeStream();

                    return;
                }

                schedule(async () => {

                    await refreshSnapshot();

                });

            }, TRACKING_CONFIG.HEARTBEAT_INTERVAL_MS);


        } catch (error) {

            await cleanup();

            // Forward errors to Express before SSE starts.
            if (!res.headersSent && !res.destroyed) {

                next(error);

                return;
            }

            // HTTP status cannot change after headers are sent.
            if (!res.writableEnded && !res.destroyed) {

                res.end();
            }
        }
    }
}

export const trackingController =
    new TrackingController();
