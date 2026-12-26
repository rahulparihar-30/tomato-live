import prisma from "../../database/prisma.js";
import { AppError } from "../../utils/app-error.js";
import type { AuthPayload } from "../auth/auth.types.js";
import { RiderLocationService } from "./rider-location.service.js";
import type { UpdateLocationInput } from "./rider.validation.js";
import { dispatchService } from "../dispatch/dispatch.service.js";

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
    async getOffers(
        riderId: string,
        actor: AuthPayload
    ) {

        if (actor.role !== "RIDER") {
            throw new AppError(
                403,
                "FORBIDDEN",
                "Only riders can access offers."
            );
        }

        const rider = await prisma.rider.findUnique({
            where: {
                id: riderId
            },
            select: {
                userId: true,
                isActive: true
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
                "You cannot access another rider's offers."
            );
        }

        if (!rider.isActive) {
            throw new AppError(
                403,
                "RIDER_INACTIVE",
                "Rider account is inactive."
            );
        }

        const offers = await prisma.dispatchOffer.findMany({
            where: {
                riderId,
                status: "PENDING",

                expiresAt: {
                    gt: new Date()
                },

                order: {
                    status: "READY",
                    riderId: null
                }
            },

            orderBy: {
                createdAt: "asc"
            },

            select: {
                id: true,
                orderId: true
            }
        });

        return {
            offers: offers.map(offer => ({
                offer_id: offer.id,
                order_id: offer.orderId
            }))
        };
    }

    async isOnline(
        riderId: string
    ) {
        const exists = await prisma.rider.findUnique({
            where: {
                id: riderId
            },
            select: {
                id: true,
                isActive: true
            }
        })

        if (!exists?.isActive) {
            throw new AppError(404, "RIDER_NOT_FOUND", "Rider does not exist");
        }
        return locationService.isOnline(riderId);
    }

    async acceptOffer(
    riderId: string,
    offerId: string,
    actor: AuthPayload
) {
    return await dispatchService.acceptOffer(
        riderId,
        offerId,
        actor
    );
}
}