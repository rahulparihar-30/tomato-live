import { z } from "zod"

export const registerSchema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.email().trim().toLowerCase(),
    password: z.string().trim().min(8).refine(
        password => Buffer.byteLength(password, "utf-8") <= 72,
        "Password must not exceed 72 bytes"
    )
}).strict();

export const loginSchema = z.object({
    email: z.email().trim().toLowerCase(),
    password: z.string().min(1)
}).strict()

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;