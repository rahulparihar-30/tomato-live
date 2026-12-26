import type { Request, Response, NextFunction } from "express";

import { OrderService } from "./order.service.js";
import {
    createOrderSchema,
    idempotencyKeySchema,
    orderIdSchema,
    updateOrderStatusSchema
} from "./order.validation.js";

import { AppError } from "../../utils/app-error.js";

const orderService = new OrderService();

function serializeOrder<T extends {
    requestHash: string;
    idempotencyKey: string;
    total: unknown;
}>(order: T) {

    const {
        requestHash,
        idempotencyKey,
        total,
        ...publicOrder
    } = order;

    return {
        ...publicOrder,
        total: Number(total)
    };
}

export class OrderController {

    async createOrder(
        req: Request,
        res: Response,
        next: NextFunction
    ) {
        try {
            // 1. Extract authenticated customer
            const customerId = req.user?.userId;

            if (!customerId) {
                throw new AppError(
                    401,
                    "UNAUTHORIZED",
                    "Authentication required."
                );
            }

            // 2. Extract and validate idempotency key
            const idempotencyKey = idempotencyKeySchema.parse(
                req.get("Idempotency-Key")
            );

            // 3. Validate request body
            const order = createOrderSchema.parse(req.body);

            // 4. Call service
            const result = await orderService.createOrder(
                customerId,
                idempotencyKey,
                order
            );

            // 5. Return response
            return res
                .status(result.created ? 201 : 200)
                .json(serializeOrder(result.order));

        } catch (error) {
            next(error);
        }
    }

    async getOrder(
        req: Request,
        res: Response,
        next: NextFunction
    ) {
        try {
            const actor = req.user;

            if (!actor) {
                throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
            }

            const orderId = orderIdSchema.parse(req.params.id);

            const order = await orderService.getOrder(orderId, actor);
            return res.status(200).json(serializeOrder(order))
        } catch (error) {
            next(error)
        }
    }

    async updateOrderStatus(
        req: Request,
        res: Response,
        next: NextFunction
    ) {
        try {
            const actor = req.user;
            if (!actor) {
                throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
            }
            const orderId = orderIdSchema.parse(req.params.id);
            const data = updateOrderStatusSchema.parse(req.body)

            const order = await orderService.updateOrderStatus(orderId, actor, data)
            return res.status(200).json(serializeOrder(order))
        } catch (error) {
            next(error)
        }
    }
}