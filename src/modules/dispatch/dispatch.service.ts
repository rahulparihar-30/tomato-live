
import { randomUUID } from "node:crypto";

import prisma from "../../database/prisma.js";

import {
    RiderLocationService
} from "../riders/rider-location.service.js";

import {
    DISPATCH_CONFIG
} from "./dispatch.constants.js";

import {
    enqueueDispatch,
    enqueueOfferExpiration
} from "../../queues/dispatch.queue.js";

import { AppError } from "../../utils/app-error.js";
import type { AuthPayload } from "../auth/auth.types.js";

import { trackingPubSubService } from "../tracking/tracking-pubsub.service.js";

const locationService = new RiderLocationService();


export class DispatchService {

    // ==========================================
    // 1. DISPATCH ORDER
    // ==========================================

    async dispatchOrder(orderId: string): Promise<void> {

        // Fetch order and restaurant coordinates
        const order = await prisma.order.findUnique({
            where: {
                id: orderId
            },
            include: {
                restaurant: {
                    select: {
                        latitude: true,
                        longitude: true
                    }
                }
            }
        });

        // Ignore deleted or nonexistent orders
        if (!order) {
            return;
        }

        // Dispatch only READY and unassigned orders
        if (
            order.status !== "READY" ||
            order.riderId !== null
        ) {
            return;
        }


        // ==========================================
        // 2. CHECK EXISTING PENDING OFFER
        // ==========================================

        const existingOffer =
            await prisma.dispatchOffer.findFirst({
                where: {
                    orderId,
                    status: "PENDING"
                }
            });

        if (existingOffer) {

            // Ensure expiration job exists.
            // Also handles retry after a worker crash.

            await enqueueOfferExpiration(
                orderId,
                existingOffer.id,
                existingOffer.expiresAt
            );

            return;
        }


        // ==========================================
        // 3. FIND NEARBY ONLINE RIDERS
        // ==========================================

        const nearbyRiders =
            await locationService.findNearbyRiders(
                order.restaurant.latitude,
                order.restaurant.longitude,
                DISPATCH_CONFIG.RADIUS_KM
            );

        if (nearbyRiders.length === 0) {

            await this.retryDispatch(orderId);

            return;
        }


        // ==========================================
        // 4. FETCH RIDER CAPACITY
        // ==========================================

        const riders = await prisma.rider.findMany({
            where: {
                id: {
                    in: nearbyRiders
                },
                isActive: true
            },
            select: {
                id: true,
                capacity: true,
                activeOrders: true,
                _count: { select: { offers: { where: { status: "PENDING", expiresAt: { gt: new Date() } } } } }
            }
        });

        const availableRiders = new Set(
            riders
                .filter(
                    rider =>
                        rider.activeOrders < rider.capacity
                )
                .map(rider => rider.id)
        );


        // ==========================================
        // 5. CHECK PREVIOUS OFFERS
        // ==========================================

        const previousOffers =
            await prisma.dispatchOffer.findMany({
                where: {
                    orderId,
                    status: {
                        in: [
                            "EXPIRED",
                            "REJECTED",
                            "CANCELLED"
                        ]
                    }
                },
                select: {
                    riderId: true,
                    updatedAt: true
                }
            });

        // Avoid immediately offering the same order
        // to a rider who recently ignored it.

        const cooldownMs = 120000;

        const recentlyTriedRiders = new Set(
            previousOffers
                .filter(offer =>
                    Date.now() -
                    offer.updatedAt.getTime() <
                    cooldownMs
                )
                .map(offer => offer.riderId)
        );


        // ==========================================
        // 6. SELECT NEAREST ELIGIBLE RIDER
        // ==========================================

        const eligible = nearbyRiders.filter(
            riderId =>
                availableRiders.has(riderId) &&
                !recentlyTriedRiders.has(riderId)
        );

        // Spread bursts across nearby riders with room for outstanding offers.
        // Pending offers are advisory. The atomic acceptance check is authoritative.
        const slots = new Set(riders.filter(r => r.activeOrders + r._count.offers < r.capacity).map(r => r.id));
        const selectedRiderId = eligible.find(id => slots.has(id)) ?? eligible[0];

        if (!selectedRiderId) {

            await this.retryDispatch(orderId);

            return;
        }


        // ==========================================
        // 7. CREATE OFFER
        // ==========================================

        const offer = await this.createOffer(
            orderId,
            selectedRiderId
        );

        if (!offer) {

            await this.retryDispatch(orderId);

            return;
        }


        // ==========================================
        // 8. SCHEDULE EXPIRATION
        // ==========================================

        await enqueueOfferExpiration(
            orderId,
            offer.id,
            offer.expiresAt
        );

        console.log(
            `[Dispatch] Order ${orderId} offered to rider ${offer.riderId}`
        );
    }


    // ==========================================
    // 9. CONCURRENCY-SAFE OFFER CREATION
    // ==========================================

    private async createOffer(
        orderId: string,
        riderId: string
    ) {

        return await prisma.$transaction(async tx => {

            // Serialize dispatch operations
            // for the same order.

            await tx.$queryRaw`
                SELECT id
                FROM orders
                WHERE id = ${orderId}
                FOR UPDATE
            `;

            // Recheck order after acquiring lock
            const order = await tx.order.findUnique({
                where: {
                    id: orderId
                },
                select: {
                    status: true,
                    riderId: true
                }
            });

            if (
                !order ||
                order.status !== "READY" ||
                order.riderId !== null
            ) {
                return null;
            }

            // Another worker may already have
            // created an offer.

            const existingOffer =
                await tx.dispatchOffer.findFirst({
                    where: {
                        orderId,
                        status: "PENDING"
                    }
                });

            if (existingOffer) {
                return existingOffer;
            }

            // Recheck rider capacity
            const rider = await tx.rider.findUnique({
                where: {
                    id: riderId
                },
                select: {
                    isActive: true,
                    capacity: true,
                    activeOrders: true
                }
            });

            if (
                !rider ||
                !rider.isActive ||
                rider.activeOrders >= rider.capacity
            ) {
                return null;
            }

            const expiresAt = new Date(
                Date.now() +
                DISPATCH_CONFIG.OFFER_TIMEOUT_SECONDS * 1000
            );

            return await tx.dispatchOffer.create({
                data: {
                    orderId,
                    riderId,
                    status: "PENDING",
                    expiresAt
                }
            });
        });
    }


    // ==========================================
    // 10. RETRY DISPATCH
    // ==========================================

    private async retryDispatch(
        orderId: string
    ): Promise<void> {

        const bucket = Math.floor(
            Date.now() / DISPATCH_CONFIG.RETRY_DELAY_MS
        );

        await enqueueDispatch(
            orderId,
            `retry-${bucket}`,
            DISPATCH_CONFIG.RETRY_DELAY_MS
        );
    }


    async acceptOffer(
        riderId: string,
        offerId: string,
        actor: AuthPayload
    ) {

        // 1. Validate actor role
        if (actor.role !== "RIDER") {
            throw new AppError(
                403,
                "FORBIDDEN",
                "Only riders can accept offers."
            );
        }

        // 2. Verify rider ownership
        const rider = await prisma.rider.findUnique({
            where: {
                id: riderId
            }
        });

        if (!rider) {
            throw new AppError(
                404,
                "RIDER_NOT_FOUND",
                "Rider does not exist."
            );
        }

        if (rider.userId !== actor.userId) {
            throw new AppError(
                403,
                "ACCESS_DENIED",
                "You cannot accept another rider's offer."
            );
        }

        if (!rider.isActive) {
            throw new AppError(
                403,
                "RIDER_INACTIVE",
                "Rider account is inactive."
            );
        }

        // 3. Find the offer
        const existingOffer =
            await prisma.dispatchOffer.findUnique({
                where: {
                    id: offerId
                }
            });

        if (!existingOffer) {
            throw new AppError(
                404,
                "OFFER_NOT_FOUND",
                "Offer does not exist."
            );
        }

        if (existingOffer.riderId !== riderId) {
            throw new AppError(
                403,
                "ACCESS_DENIED",
                "This offer belongs to another rider."
            );
        }

        // 4. Check rider presence
        const online = await locationService.isOnline(riderId);

        if (!online && existingOffer.status !== "ACCEPTED") {
            throw new AppError(
                409,
                "RIDER_OFFLINE",
                "Send a location update before accepting."
            );
        }

        // 5. Begin atomic assignment
        const result = await prisma.$transaction(async (tx) => {

            // Lock the order first.
            // Dispatch and expiration workers should
            // follow the same locking order.

            await tx.$queryRaw`
            SELECT id
            FROM orders
            WHERE id = ${existingOffer.orderId}
            FOR UPDATE
        `;

            // 6. Fetch latest offer state
            const offer = await tx.dispatchOffer.findUnique({
                where: {
                    id: offerId
                },
                include: {
                    order: true
                }
            });

            if (!offer) {
                throw new AppError(
                    404,
                    "OFFER_NOT_FOUND",
                    "Offer does not exist."
                );
            }

            if (offer.riderId !== riderId) {
                throw new AppError(
                    403,
                    "ACCESS_DENIED",
                    "Offer belongs to another rider."
                );
            }

            // 7. Handle duplicate acceptance requests
            if (
                offer.status === "ACCEPTED" &&
                offer.order.riderId === riderId
            ) {
                return {
                    offer_id: offer.id,
                    order_id: offer.orderId,
                    rider_id: riderId,
                    status: "ACCEPTED"
                };
            }

            // 8. Validate offer status
            if (offer.status !== "PENDING") {
                throw new AppError(
                    409,
                    "OFFER_UNAVAILABLE",
                    "Offer is no longer pending."
                );
            }

            if (offer.expiresAt.getTime() <= Date.now()) {
                throw new AppError(
                    409,
                    "OFFER_EXPIRED",
                    "Offer has expired."
                );
            }

            // 9. Validate order state
            if (
                offer.order.status !== "READY" ||
                offer.order.riderId !== null
            ) {
                throw new AppError(
                    409,
                    "ORDER_UNAVAILABLE",
                    "Order is no longer available."
                );
            }

            // 10. Atomically reserve rider capacity
            const reserved = await tx.$executeRaw`
            UPDATE riders
            SET
                "activeOrders" = "activeOrders" + 1,
                "updatedAt" = NOW()
            WHERE id = ${riderId}
            AND "isActive" = true
            AND "activeOrders" < capacity
        `;

            if (reserved !== 1) {
                throw new AppError(
                    409,
                    "RIDER_CAPACITY_FULL",
                    "Rider has no available capacity."
                );
            }

            // 11. Assign order to rider
            const assigned = await tx.order.updateMany({
                where: {
                    id: offer.orderId,
                    status: "READY",
                    riderId: null
                },
                data: {
                    riderId,
                    assignedAt: new Date()
                }
            });

            if (assigned.count !== 1) {
                throw new AppError(
                    409,
                    "ORDER_ALREADY_ASSIGNED",
                    "Order has already been assigned."
                );
            }

            // 12. Accept offer
            const now = new Date();

            const accepted =
                await tx.dispatchOffer.updateMany({
                    where: {
                        id: offerId,
                        status: "PENDING",
                        expiresAt: {
                            gt: now
                        }
                    },
                    data: {
                        status: "ACCEPTED",
                        acceptedAt: now
                    }
                });

            if (accepted.count !== 1) {
                throw new AppError(
                    409,
                    "OFFER_UNAVAILABLE",
                    "Offer expired or is no longer available."
                );
            }

            // 13. Cancel any other pending offers
            await tx.dispatchOffer.updateMany({
                where: {
                    orderId: offer.orderId,
                    id: {
                        not: offerId
                    },
                    status: "PENDING"
                },
                data: {
                    status: "CANCELLED"
                }
            });

            // 14. Return successful assignment
            return {
                offer_id: offer.id,
                order_id: offer.orderId,
                rider_id: riderId,
                status: "ACCEPTED"
            };

        });
        try {

            await trackingPubSubService.publishOrderAssignment({

                type: "ORDER_ASSIGNED",

                orderId: result.order_id,

                riderId: result.rider_id,

                timestamp: new Date().toISOString()

            });

        } catch (error) {

            console.error(
                "[Tracking] Failed to publish assignment",
                error
            );
        }

        return result;
    }

    async expireOffer(
        orderId: string,
        offerId: string
    ): Promise<void> {

        const shouldRedispatch = await prisma.$transaction(
            async (tx) => {

                // 1. Lock order row
                await tx.$queryRaw`
                SELECT id
                FROM orders
                WHERE id = ${orderId}
                FOR UPDATE
            `;

                // 2. Fetch latest offer
                const offer = await tx.dispatchOffer.findUnique({
                    where: {
                        id: offerId
                    },
                    include: {
                        order: {
                            select: {
                                id: true,
                                status: true,
                                riderId: true
                            }
                        }
                    }
                });

                // 3. Validate offer
                if (!offer || offer.orderId !== orderId) {
                    return false;
                }

                // 4. Ignore accepted offers
                if (offer.status === "ACCEPTED") {
                    return false;
                }

                // 5. Check whether order still needs dispatch
                const needsDispatch =
                    offer.order.status === "READY" &&
                    offer.order.riderId === null;

                // 6. Handle previously expired offers
                // Useful when a worker retries after a crash
                if (offer.status === "EXPIRED") {
                    return needsDispatch;
                }

                // 7. Ignore other terminal statuses
                if (offer.status !== "PENDING") {
                    return false;
                }

                // 8. Ensure the offer has actually expired
                const now = new Date();

                if (offer.expiresAt > now) {
                    throw new Error(
                        "Offer expiration job executed too early"
                    );
                }

                // 9. Atomically expire offer
                const expired =
                    await tx.dispatchOffer.updateMany({
                        where: {
                            id: offerId,
                            status: "PENDING",
                            expiresAt: {
                                lte: now
                            }
                        },
                        data: {
                            status: "EXPIRED"
                        }
                    });

                if (expired.count !== 1) {
                    return false;
                }

                return needsDispatch;
            }
        );

        // 10. Schedule redispatch outside transaction
        if (shouldRedispatch) {

            await enqueueDispatch(
                orderId,
                `expired-${offerId}`
            );

            console.log(
                `[Dispatch] Offer ${offerId} expired. ` +
                `Redispatching order ${orderId}`
            );
        }
    }


}


export const dispatchService = new DispatchService();
