
import prisma from "../../database/prisma.js";

import { Prisma } from "../../generated/prisma/client.js";
import type { OrderStatus } from "../../generated/prisma/enums.js";

import { AppError } from "../../utils/app-error.js";
import { generateHash } from "../../utils/hash.js";
import { validateTransition } from "./order.state-machine.js";

import type { AuthPayload } from "../auth/auth.types.js";

import type {
    CreateOrderInput,
    UpdateOrderStatusInput
} from "./order.validation.js";

import { trackingPubSubService } from "../tracking/tracking-pubsub.service.js";


type OrderWithOwnership = {
    customerId: string;
    restaurant: {
        userId: string;
    };
    rider: {
        userId: string;
    } | null;
};


export class OrderService {

    // ==========================================
    // 1. CREATE ORDER
    // ==========================================

    async createOrder(
        customerId: string,
        idempotencyKey: string,
        data: CreateOrderInput
    ) {

        const requestHash = generateHash(
            JSON.stringify({
                restaurantId: data.restaurantId,
                total: data.total,
                deliveryLatitude: data.deliveryLatitude,
                deliveryLongitude: data.deliveryLongitude
            })
        );

        // Check for an existing order
        const existingOrder = await prisma.order.findUnique({
            where: {
                customerId_idempotencyKey: {
                    customerId,
                    idempotencyKey
                }
            }
        });

        // Handle idempotent requests
        if (existingOrder) {

            if (existingOrder.requestHash !== requestHash) {
                throw new AppError(
                    409,
                    "IDEMPOTENCY_CONFLICT",
                    "Idempotency key already used with a different request."
                );
            }

            return {
                order: existingOrder,
                created: false
            };
        }

        // Validate restaurant
        const restaurant = await prisma.restaurant.findUnique({
            where: {
                id: data.restaurantId
            },
            select: {
                id: true,
                isActive: true
            }
        });

        if (!restaurant) {
            throw new AppError(
                404,
                "RESTAURANT_NOT_FOUND",
                "Restaurant does not exist."
            );
        }

        if (!restaurant.isActive) {
            throw new AppError(
                409,
                "RESTAURANT_INACTIVE",
                "Restaurant is currently unavailable."
            );
        }

        try {

            // Nested writes are automatically transactional
            const order = await prisma.order.create({
                data: {
                    customerId,
                    restaurantId: data.restaurantId,
                    total: data.total,
                    deliveryLatitude: data.deliveryLatitude,
                    deliveryLongitude: data.deliveryLongitude,
                    idempotencyKey,
                    requestHash,
                    status: "PLACED",

                    payment: {
                        create: {
                            amount: data.total,
                            status: "PENDING"
                        }
                    },

                    events: {
                        create: {
                            status: "PLACED",
                            actorId: customerId
                        }
                    }
                }
            });

            return {
                order,
                created: true
            };

        } catch (error) {

            // Handle concurrent duplicate requests
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === "P2002"
            ) {

                const existingOrder = await prisma.order.findUnique({
                    where: {
                        customerId_idempotencyKey: {
                            customerId,
                            idempotencyKey
                        }
                    }
                });

                if (existingOrder) {

                    if (existingOrder.requestHash !== requestHash) {
                        throw new AppError(
                            409,
                            "IDEMPOTENCY_CONFLICT",
                            "Idempotency key already used with a different request."
                        );
                    }

                    return {
                        order: existingOrder,
                        created: false
                    };
                }
            }

            throw error;
        }
    }


    // ==========================================
    // 2. RESOURCE OWNERSHIP
    // ==========================================

    private hasAccess(
        actor: AuthPayload,
        order: OrderWithOwnership
    ): boolean {

        switch (actor.role) {

            case "CUSTOMER":
                return order.customerId === actor.userId;

            case "RESTAURANT":
                return order.restaurant.userId === actor.userId;

            case "RIDER":
                return order.rider?.userId === actor.userId;

            case "ADMIN":
                return true;

            default:
                return false;
        }
    }


    // ==========================================
    // 3. ROLE-BASED STATUS PERMISSIONS
    // ==========================================

    private canUpdateStatus(
        actor: AuthPayload,
        status: OrderStatus
    ): boolean {

        switch (actor.role) {

            case "CUSTOMER":
                return status === "CANCELLED";

            case "RESTAURANT":
                return [
                    "ACCEPTED",
                    "READY",
                    "CANCELLED"
                ].includes(status);

            case "RIDER":
                return [
                    "PICKED_UP",
                    "DELIVERED"
                ].includes(status);

            case "ADMIN":
                return true;

            default:
                return false;
        }
    }


    // ==========================================
    // 4. GET ORDER
    // ==========================================

    async getOrder(
        orderId: string,
        actor: AuthPayload
    ) {

        const order = await prisma.order.findUnique({
            where: {
                id: orderId
            },

            include: {
                payment: true,

                restaurant: {
                    select: {
                        id: true,
                        name: true,
                        latitude: true,
                        longitude: true,
                        userId: true
                    }
                },

                rider: {
                    select: {
                        id: true,
                        userId: true
                    }
                }
            }
        });

        if (!order) {
            throw new AppError(
                404,
                "ORDER_NOT_FOUND",
                "Order does not exist."
            );
        }

        if (!this.hasAccess(actor, order)) {
            throw new AppError(
                403,
                "ACCESS_DENIED",
                "You cannot access this order."
            );
        }

        return order;
    }


    // ==========================================
    // 5. UPDATE ORDER STATUS
    // ==========================================

    async updateOrderStatus(
        orderId: string,
        actor: AuthPayload,
        data: UpdateOrderStatusInput
    ) {

        const updatedOrder =  await prisma.$transaction(async (tx) => {

            await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
            const order = await tx.order.findUnique({
                where: {
                    id: orderId
                },

                include: {
                    payment: true,

                    restaurant: {
                        select: {
                            userId: true
                        }
                    },

                    rider: {
                        select: {
                            userId: true
                        }
                    }
                }
            });

            // 2. Check order existence
            if (!order) {
                throw new AppError(
                    404,
                    "ORDER_NOT_FOUND",
                    "Order does not exist."
                );
            }

            // 3. Verify resource ownership
            if (!this.hasAccess(actor, order)) {
                throw new AppError(
                    403,
                    "ACCESS_DENIED",
                    "You cannot update this order."
                );
            }

            // 4. Verify role-specific permissions
            if (!this.canUpdateStatus(actor, data.status)) {
                throw new AppError(
                    403,
                    "FORBIDDEN_STATUS_UPDATE",
                    "You cannot perform this status update."
                );
            }

            // 5. Validate state transition
            validateTransition(
                order.status,
                data.status
            );

            // 6. Verify payment before accepting
            if (
                data.status === "ACCEPTED" &&
                order.payment?.status !== "SUCCEEDED"
            ) {
                throw new AppError(
                    409,
                    "PAYMENT_REQUIRED",
                    "Payment must succeed before accepting an order."
                );
            }

            // 7. Customer cancellation rules
            if (
                actor.role === "CUSTOMER" &&
                data.status === "CANCELLED" &&
                order.status !== "PLACED"
            ) {
                throw new AppError(
                    409,
                    "CANCELLATION_NOT_ALLOWED",
                    "Customer cannot cancel an accepted order."
                );
            }

            // 8. Verify rider assignment
            if (
                ["PICKED_UP", "DELIVERED"].includes(data.status) &&
                !order.riderId
            ) {
                throw new AppError(
                    409,
                    "RIDER_NOT_ASSIGNED",
                    "No rider is assigned to this order."
                );
            }

            // 9. Prepare update data
            const now = new Date();

            const updateData: Prisma.OrderUpdateManyMutationInput = {
                status: data.status
            };

            switch (data.status) {

                case "ACCEPTED":
                    updateData.acceptedAt = now;
                    break;

                case "READY":
                    updateData.readyAt = now;
                    break;

                case "PICKED_UP":
                    updateData.pickedUpAt = now;
                    break;

                case "DELIVERED":
                    updateData.deliveredAt = now;
                    break;

                case "CANCELLED":
                    updateData.cancelledAt = now;
                    updateData.cancellationReason =
                        data.reason ?? "Order cancelled";
                    break;
            }

            // 10. Compare-and-Set update
            // Prevents concurrent requests from
            // applying the same transition twice

            const updated = await tx.order.updateMany({
                where: {
                    id: orderId,
                    status: order.status,
                    riderId: order.riderId
                },
                data: updateData
            });

            if (updated.count !== 1) {
                throw new AppError(
                    409,
                    "CONCURRENT_UPDATE",
                    "Order has changed. Please retry."
                );
            }

            // 11. Record order history
            await tx.orderEvent.create({
                data: {
                    orderId,
                    oldStatus: order.status,
                    status: data.status,
                    actorId: actor.userId
                }
            });

            // 12. Schedule asynchronous dispatch
            if (data.status === "READY") {

                await tx.outboxEvent.create({
                    data: {
                        eventType: "ORDER_READY",
                        aggregateId: orderId,
                        payload: {
                            orderId,
                            restaurantId: order.restaurantId
                        },
                        status: "PENDING"
                    }
                });
            }

            // 13. Release rider capacity
            if (
                data.status === "DELIVERED" &&
                order.riderId
            ) {

                const released = await tx.rider.updateMany({
                    where: {
                        id: order.riderId,
                        activeOrders: {
                            gt: 0
                        }
                    },

                    data: {
                        activeOrders: {
                            decrement: 1
                        }
                    }
                });

                if (released.count !== 1) {
                    throw new AppError(
                        409,
                        "INVALID_RIDER_CAPACITY",
                        "Unable to release rider capacity."
                    );
                }
            }

            // 14. Schedule refund for paid cancellation
            if (
                data.status === "CANCELLED" &&
                order.payment?.status === "SUCCEEDED"
            ) {

                await tx.outboxEvent.create({
                    data: {
                        eventType: "REFUND_REQUESTED",
                        aggregateId: orderId,
                        payload: {
                            orderId,
                            paymentId: order.payment.id
                        },
                        status: "PENDING"
                    }
                });
            }

            // 15. Return updated order
            return await tx.order.findUniqueOrThrow({
                where: {
                    id: orderId
                }
            });
        });

        try {

            await trackingPubSubService.publishOrderStatus({

                type: "ORDER_STATUS_UPDATED",

                orderId: updatedOrder.id,

                status: updatedOrder.status,

                riderId: updatedOrder.riderId,

                timestamp: new Date().toISOString()

            });

        } catch (error) {

            console.error(
                "[Tracking] Status broadcast failed",
                error
            );
        }

        return updatedOrder;
    }
}
