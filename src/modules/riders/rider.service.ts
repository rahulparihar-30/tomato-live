import prisma from "../../database/prisma.js";
import { AppError } from "../../utils/app-error.js";
import type { AuthPayload } from "../auth/auth.types.js";
import { RiderLocationService } from "./rider-location.service.js";
import type { UpdateLocationInput } from "./rider.validation.js";

const locationService = new RiderLocationService();

export class RiderService {
    async updateLocation(
        riderId: string,
        actor: AuthPayload,
        data: UpdateLocationInput
    ) {
        if (actor.role !== "RIDER") {
            throw new AppError(403, "FORBIDDEN", "Only riders can update rider locations.");
        }

        const rider = await prisma.rider.findUnique({
            where: { id: riderId },
            select: {
                id: true,
                userId: true,
                isActive: true
            }
        });

        if (!rider) {
            throw new AppError(404, "RIDER_NOT_FOUND", "Rider does not exist.");
        }

        if (rider.userId !== actor.userId) {
            throw new AppError(403, "ACCESS_DENIED", "You cannot update another rider's location.");
        }

        if (!rider.isActive) {
            throw new AppError(403, "RIDER_INACTIVE", "Rider account is inactive")
        }

        return await locationService.updateLocation(riderId, data)
    }
}
