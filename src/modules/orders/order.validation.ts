import { z } from "zod";

export const createOrderSchema = z.object({
    restaurantId: z.string().uuid(),
    total: z.number().positive().max(9999999999.99).multipleOf(0.01),
    deliveryLatitude: z.number().min(-85.05112878).max(85.05112878),
    deliveryLongitude: z.number().min(-180).max(180),
}).strict();

export const updateOrderStatusSchema = z.object({
    status: z.enum([
        "ACCEPTED",
        "READY",
        "PICKED_UP",
        "DELIVERED",
        "CANCELLED"
    ]),
    reason: z.string().trim().max(500).optional()
})
export const orderIdSchema = z.string().uuid();
export const idempotencyKeySchema = z.string().trim().min(1).max(128);
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>
