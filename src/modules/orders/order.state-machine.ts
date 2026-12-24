import type { OrderStatus } from "../../generated/prisma/enums.js";

import { AppError } from "../../utils/app-error.js";

const transitions: Record<OrderStatus, OrderStatus[]> = {
    PLACED: ["ACCEPTED", "CANCELLED"],

    ACCEPTED: ["READY", "CANCELLED"],

    READY: ["PICKED_UP"],

    PICKED_UP: ["DELIVERED"],

    DELIVERED: [],

    CANCELLED: []
};

export function canTransition(
    currentStatus: OrderStatus,
    nextStatus: OrderStatus
): boolean {
    return transitions[currentStatus].includes(nextStatus);
}

export function validateTransition(
    currentStatus: OrderStatus,
    nextStatus: OrderStatus
): void {
    if (!canTransition(currentStatus, nextStatus)) {
        throw new AppError(
            409,
            "INVALID_STATE_TRANSITION",
            `Cannot transition from ${currentStatus} to ${nextStatus}`
        );
    }
}