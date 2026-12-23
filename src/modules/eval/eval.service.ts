
import { randomUUID, randomBytes } from "node:crypto";
import prisma from "../../database/prisma.js";
import { generateToken } from "../../utils/jwt.js";
import { hashPassword } from "../../utils/password.js";
import { generateNearbyLocation } from "../../utils/geo.js";

import type { CreateActorsInput } from "./eval.validation.js";
import type { CreateAcorsResponse } from "./eval.types.js";
import type { Prisma } from "../../generated/prisma/client.js";
import redis from "../../config/redis.js";

export class EvalService {
    async createActors(
        data: CreateActorsInput
    ): Promise<CreateAcorsResponse> {

        const batchId = randomUUID();
        const password = randomBytes(32).toString("hex");
        const passwordHash = await hashPassword(password);

        const users: Prisma.UserCreateManyInput[] = [];
        const riders: Prisma.RiderCreateManyInput[] = [];
        const restaurants: Prisma.RestaurantCreateManyInput[] = [];

        const response: CreateAcorsResponse = {
            riders: [],
            restaurants: [],
            customers: []
        };

        // 1. Create rider accounts
        for (let i = 0; i < data.riders; i++) {

            const userId = randomUUID();
            const riderId = randomUUID();

            users.push({
                id: userId,
                name: `Eval Rider ${i}`,
                email: `rider-${batchId}-${i}@example.test`,
                passwordHash,
                role: "RIDER"
            });

            riders.push({
                id: riderId,
                userId,
                capacity: data.rider_capacity,
                activeOrders: 0
            });

            response.riders.push({
                id: riderId,
                capacity: data.rider_capacity,
                token: generateToken({
                    userId,
                    role: "RIDER",
                    riderId
                })
            });
        }

        // 2. Create restaurant accounts
        for (let i = 0; i < data.restaurants; i++) {

            const userId = randomUUID();
            const restaurantId = randomUUID();

            const location = generateNearbyLocation(
                data.near.lat,
                data.near.lng
            );

            users.push({
                id: userId,
                name: `Eval Restaurant Owner ${i}`,
                email: `restaurant-${batchId}-${i}@example.test`,
                passwordHash,
                role: "RESTAURANT"
            });

            restaurants.push({
                id: restaurantId,
                userId,
                name: `Eval Restaurant ${i}`,
                latitude: location.lat,
                longitude: location.lng
            });

            response.restaurants.push({
                id: restaurantId,
                token: generateToken({
                    userId,
                    role: "RESTAURANT",
                    restaurantIds: [restaurantId]
                })
            });
        }

        // 3. Create customer accounts
        for (let i = 0; i < data.customers; i++) {

            const userId = randomUUID();

            users.push({
                id: userId,
                name: `Eval Customer ${i}`,
                email: `customer-${batchId}-${i}@example.test`,
                passwordHash,
                role: "CUSTOMER"
            });

            response.customers.push({
                id: userId,
                token: generateToken({
                    userId,
                    role: "CUSTOMER"
                })
            });
        }

        // 4. Persist records atomically
        await prisma.$transaction(async (tx) => {

            if (users.length) {
                await tx.user.createMany({
                    data: users
                });
            }

            if (riders.length) {
                await tx.rider.createMany({
                    data: riders
                });
            }

            if (restaurants.length) {
                await tx.restaurant.createMany({
                    data: restaurants
                });
            }
        });

        // TODO: Initialize rider locations in Redis (M3)
        if (response.riders.length > 0) {
            const pipeline = redis.pipeline();
            for (const rider of response.riders) {

                const location = generateNearbyLocation(
                    data.near.lat,
                    data.near.lng
                )

                pipeline.geoadd(
                    "riders:locations",
                    location.lng,
                    location.lat,
                    rider.id
                );

                pipeline.set(
                    `rider:${rider.id}:heartbeat`,
                    "1",
                    "EX",
                    60
                )
            }

            const result = await pipeline.exec();

            if (!result || result.some(([error]) => error)) {
                throw new Error("Failed to initialize rider locations")
            }
        }
        // 5. Return evaluation actors
        return response;
    }
}
