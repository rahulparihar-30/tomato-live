import { z } from "zod";

export const createActorsSchema = z.object({
    riders: z.number().int().min(0).max(1000),
    restaurants: z.number().int().min(0).max(1000),
    customers: z.number().int().min(0).max(1000),

    near: z.object({
        lat: z.number().min(-85.05112878).max(85.05112878),
        lng: z.number().min(-180).max(180)
    }),

    rider_capacity: z.number().int().positive()
}).strict();

export type CreateActorsInput = z.infer<
    typeof createActorsSchema
>;