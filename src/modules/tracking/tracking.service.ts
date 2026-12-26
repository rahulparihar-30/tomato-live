
import prisma from "../../database/prisma.js";

import { AppError } from "../../utils/app-error.js";

import type {
    AuthPayload
} from "../auth/auth.types.js";

import {
    RiderLocationService
} from "../riders/rider-location.service.js";

import { etaService } from "./eta.service.js";

import type {
    TrackingSnapshot
} from "./tracking.types.js";


const locationService = new RiderLocationService();


export class TrackingService {

    async getTrackingSnapshot(
        orderId: string,
        actor: AuthPayload
    ): Promise<TrackingSnapshot> {

        // 1. Fetch order and restaurant details
        const order = await prisma.order.findUnique({

            where: {
                id: orderId
            },

            select: {
                id: true,
                status: true,
                customerId: true,
                riderId: true,

                deliveryLatitude: true,
                deliveryLongitude: true,

                restaurant: {
                    select: {
                        latitude: true,
                        longitude: true
                    }
                }
            }
        });

        // 2. Validate order
        if (!order) {

            throw new AppError(
                404,
                "ORDER_NOT_FOUND",
                "Order does not exist."
            );
        }

        // 3. Verify ownership
        const authorized =
            actor.role === "ADMIN" ||
            (
                actor.role === "CUSTOMER" &&
                order.customerId === actor.userId
            );

        if (!authorized) {

            throw new AppError(
                403,
                "ACCESS_DENIED",
                "You cannot track this order."
            );
        }

        // 4. Prepare coordinates
        const restaurantLocation = {
            lat: order.restaurant.latitude,
            lng: order.restaurant.longitude
        };

        const deliveryLocation = {
            lat: order.deliveryLatitude,
            lng: order.deliveryLongitude
        };

        const terminal =
            order.status === "DELIVERED" ||
            order.status === "CANCELLED";

        // 5. Retrieve rider location and presence
        let riderLocation = null;
        let riderOnline = false;

        if (order.riderId && !terminal) {

            const [location, online] =
                await Promise.all([

                    locationService.getLocation(
                        order.riderId
                    ),

                    locationService.isOnline(
                        order.riderId
                    )

                ]);

            riderOnline = online;

            // Do not use stale coordinates for ETA.
            riderLocation = online ? location : null;
        }

        // 6. Calculate ETA
        const eta = etaService.calculateETA({

            status: order.status,

            riderLocation,

            restaurantLocation,

            deliveryLocation
        });

        // 7. Return tracking snapshot
        return {

            orderId: order.id,

            status: order.status,

            riderId: order.riderId,

            riderLocation,

            riderOnline,

            restaurantLocation,

            deliveryLocation,

            distanceKm: eta?.distanceKm ?? null,

            etaMinutes: eta?.etaMinutes ?? null,

            timestamp: new Date().toISOString()
        };
    }
}

export const trackingService = new TrackingService();
