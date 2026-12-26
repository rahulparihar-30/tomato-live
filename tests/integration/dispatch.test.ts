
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


describe("Atomic dispatch acceptance", () => {

    it("accepts the same offer 20 times without double assignment",
        async () => {

            const actors = await createActors(
                1, 1, 1, 2
            );

            const rider = actors.riders[0];

            await updateLocation(rider);

            const orderId = await createReadyOrder(
                actors.customers[0],
                actors.restaurants[0]
            );

            const offer = await waitFor(async () => {

                const offers = await getOffers(rider);

                return offers.find(
                    offer => offer.order_id === orderId
                );
            });

            const responses = await Promise.all(
                Array.from({ length: 20 }, () =>
                    acceptOffer(
                        rider,
                        offer.offer_id
                    )
                )
            );

            expect(
                responses.every(
                    response => response.status === 200
                )
            ).toBe(true);

            const updatedRider =
                await prisma.rider.findUniqueOrThrow({
                    where: {
                        id: rider.id
                    }
                });

            const order =
                await prisma.order.findUniqueOrThrow({
                    where: {
                        id: orderId
                    }
                });

            const acceptedOffers =
                await prisma.dispatchOffer.count({
                    where: {
                        orderId,
                        status: "ACCEPTED"
                    }
                });

            expect(updatedRider.activeOrders).toBe(1);

            expect(order.riderId).toBe(rider.id);

            expect(acceptedOffers).toBe(1);
        }
    );

    afterAll(async () => {
        await prisma.$disconnect();
    });
});
