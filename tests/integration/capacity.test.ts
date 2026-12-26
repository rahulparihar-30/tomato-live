
import {
    describe,
    it,
    expect,
    afterAll
} from "vitest";

import prisma from "../../src/database/prisma.js";

import {
    createActors,
    createReadyOrder,
    updateLocation,
    getOffers,
    acceptOffer,
    waitFor
} from "../helpers/api.helper.js";


describe("Rider capacity concurrency", () => {

    it("never exceeds rider capacity",
        async () => {

            const lat = 25 + Math.random() * 15;
            const actors = await createActors(
                1, 1, 1, 2, { lat, lng: 88.36 }
            );

            const rider = actors.riders[0];

            const customer = actors.customers[0];

            const restaurant = actors.restaurants[0];

            await updateLocation(rider, lat, 88.36);

            // Create five READY orders concurrently
            const orderIds = await Promise.all(
                Array.from({ length: 5 }, () =>
                    createReadyOrder(
                        customer,
                        restaurant
                    )
                )
            );

            const offers = await waitFor(async () => {

                const allOffers = await getOffers(rider);

                const matching = allOffers.filter(
                    offer =>
                        orderIds.includes(offer.order_id)
                );

                return matching.length === 5
                    ? matching
                    : undefined;
            });

            // Accept all five offers simultaneously
            const responses = await Promise.all(
                offers.map(offer =>
                    acceptOffer(
                        rider,
                        offer.offer_id
                    )
                )
            );

            const successful = responses.filter(
                response => response.status === 200
            );

            const rejected = responses.filter(
                response => response.status === 409
            );

            expect(successful.length).toBe(2);

            expect(rejected.length).toBe(3);

            const updatedRider =
                await prisma.rider.findUniqueOrThrow({
                    where: {
                        id: rider.id
                    }
                });

            expect(updatedRider.activeOrders).toBe(2);

            expect(
                updatedRider.activeOrders
            ).toBeLessThanOrEqual(
                updatedRider.capacity
            );

            const assignedOrders =
                await prisma.order.count({
                    where: {
                        id: {
                            in: orderIds
                        },
                        riderId: rider.id
                    }
                });

            expect(assignedOrders).toBe(2);
        }
    );

    afterAll(async () => {
        await prisma.$disconnect();
    });
});
