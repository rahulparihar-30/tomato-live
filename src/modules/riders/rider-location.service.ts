
import redis from "../../config/redis.js";

import type {
    UpdateLocationInput
} from "./rider.validation.js";

import {
    trackingPubSubService
} from "../tracking/tracking-pubsub.service.js";

export class RiderLocationService {

    private readonly GEO_KEY = "riders:locations";

    private readonly OFFLINE_SECONDS = 60;

    private heartbeatKey(riderId: string): string {
        return `rider:${riderId}:heartbeat`;
    }

    private lastSeenKey(riderId: string): string {
        return `rider:${riderId}:last_seen`;
    }


    // 1. Update rider location


    async updateLocation(
        riderId: string,
        data: UpdateLocationInput
    ) {

        const timestamp = Date.now();

        const updatedAt = new Date(timestamp).toISOString();

        const result = await redis
            .multi()
            .geoadd(
                "riders:locations",
                data.lng,
                data.lat,
                riderId
            )
            .set(
                `rider:${riderId}:heartbeat`,
                "1",
                "EX",
                60
            )
            .set(
                `rider:${riderId}:last_seen`,
                timestamp.toString()
            )
            .exec();

        if (!result || result.some(([error]) => error)) {

            throw new Error(
                "Failed to update rider location"
            );
        }

        // Publish only after storing the location successfully.
        try {

            await trackingPubSubService.publishRiderLocation({

                type: "RIDER_LOCATION_UPDATED",

                riderId,

                lat: data.lat,

                lng: data.lng,

                timestamp: updatedAt

            });

        } catch (error) {

            console.error(
                "[Tracking] Location broadcast failed",
                error
            );
        }

        return {

            riderId,

            lat: data.lat,

            lng: data.lng,

            online: true,

            updatedAt
        };
    }



    // 2. Check if rider is online

    async isOnline(
        riderId: string
    ): Promise<boolean> {

        const exists = await redis.exists(
            this.heartbeatKey(riderId)
        );

        return exists === 1;
    }


    // 3. Retrieve rider coordinates

    async getLocation(riderId: string) {

        const positions = await redis.geopos(
            this.GEO_KEY,
            riderId
        );

        const position = positions[0];

        if (!position) {
            return null;
        }

        const [lng, lat] = position;

        return {
            lat: Number(lat),
            lng: Number(lng)
        };
    }


    // 4. Retrieve last seen timestamp

    async getLastSeen(riderId: string) {

        const timestamp = await redis.get(
            this.lastSeenKey(riderId)
        );

        return timestamp
            ? new Date(Number(timestamp)).toISOString()
            : null;
    }


    // 5. Find nearby online riders

    async findNearbyRiders(
        lat: number,
        lng: number,
        radiusKm: number = 5
    ): Promise<string[]> {

        const riders = await redis.geosearch(
            this.GEO_KEY,
            "FROMLONLAT",
            lng,
            lat,
            "BYRADIUS",
            radiusKm,
            "km",
            "ASC"
        ) as string[];

        if (riders.length === 0) {
            return [];
        }

        // Batch heartbeat checks
        const pipeline = redis.pipeline();

        for (const riderId of riders) {
            pipeline.exists(
                this.heartbeatKey(riderId)
            );
        }

        const results = await pipeline.exec();

        if (
            !results ||
            results.some(([error]) => error !== null)
        ) {
            throw new Error(
                "Failed to check rider availability."
            );
        }

        return riders.filter(
            (_, index) => results[index]?.[1] === 1
        );
    }
}
