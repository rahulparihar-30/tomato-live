import {
    calculateDistance,
    type Coordinates
} from "../../utils/geo.js";

import {
    TRACKING_CONFIG
} from "./tracking.constants.js";

import type {
    OrderStatus
} from "../../generated/prisma/enums.js";


interface ETAInput {
    status: OrderStatus;
    riderLocation: Coordinates | null;
    restaurantLocation: Coordinates;
    deliveryLocation: Coordinates;
}

export interface ETAResult {
    distanceKm: number;
    etaMinutes: number;
}


export class ETAService {

    calculateETA(input: ETAInput): ETAResult | null {

        const {
            status,
            riderLocation,
            restaurantLocation,
            deliveryLocation
        } = input;

        if (status === "DELIVERED") {
            return {
                distanceKm: 0,
                etaMinutes: 0
            };
        }

        if (!riderLocation) {
            return null;
        }

        let distance = 0;
        let bufferMinutes = 0;

        switch (status) {

            case "READY":

                distance =
                    calculateDistance(
                        riderLocation,
                        restaurantLocation
                    ) +
                    calculateDistance(
                        restaurantLocation,
                        deliveryLocation
                    );

                bufferMinutes =
                    TRACKING_CONFIG.PICKUP_BUFFER_MINUTES;

                break;

            case "PICKED_UP":

                distance = calculateDistance(
                    riderLocation,
                    deliveryLocation
                );

                break;

            default:

                return null;
        }

        const roadDistance =
            distance *
            TRACKING_CONFIG.ROAD_DISTANCE_FACTOR;

        const travelMinutes =
            (roadDistance /
                TRACKING_CONFIG.AVERAGE_SPEED_KMH) * 60;

        return {
            distanceKm: Number(
                roadDistance.toFixed(2)
            ),

            etaMinutes: Math.ceil(
                travelMinutes + bufferMinutes
            )
        };
    }
}

export const etaService = new ETAService();
