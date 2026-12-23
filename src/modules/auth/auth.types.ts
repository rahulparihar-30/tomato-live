import type { Role } from "../../generated/prisma/enums.js";

export interface AuthPayload {
    userId: string;
    role: Role;
    riderId?: string;
    restaurantIds?: string[];
}