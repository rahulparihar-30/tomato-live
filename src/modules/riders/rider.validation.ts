import { z } from "zod";

export const riderIdSchema = z.string().uuid();
export const offerIdSchema = z.string().uuid();

export const updateLocationSchema = z.object({
    lat: z.number().min(-85.05112878).max(85.05112878),
    lng: z.number().min(-180).max(180)
}).strict();

export type UpdateLocationInput = z.infer<typeof updateLocationSchema>