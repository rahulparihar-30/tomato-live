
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


describe("Offer expiration and redispatch", () => {

    it("expires an unanswered offer and selects another rider",
        async () => {

            const actors = await createActors(
                2, 1, 1, 2,
                {
                    lat: 18.5204,
                    lng: 73.8567
                }
            );

            const [riderA, riderB] = actors.riders;

            await Promise.all([
                updateLocation(riderA, 18.5205, 73.8568),
                updateLocation(riderB, 18.5215, 73.8580)
            ]);

            // Keep both riders online
            const heartbeat = setInterval(() => {

                void Promise.all([
                    updateLocation(riderA, 18.5205, 73.8568),
                    updateLocation(riderB, 18.5215, 73.8580)
                ]).catch(console.error);

            }, 5000);

            try {

                const orderId = await createReadyOrder(
                    actors.customers[0],
                    actors.restaurants[0]
                );

                const firstOffer = await waitFor(
                    async () => {

                        const offer =
                            await prisma.dispatchOffer.findFirst({
                                where: {
                                    orderId,
                                    status: "PENDING"
                                }
                            });

                        return offer ?? undefined;
                    }
                );

                // Wait until the first offer expires
                await waitFor(async () => {

                    const offer =
                        await prisma.dispatchOffer.findUnique({
                            where: {
                                id: firstOffer.id
                            }
                        });

                    return offer?.status === "EXPIRED"
                        ? offer
                        : undefined;

                }, 45000);

                const secondOffer = await waitFor(
                    async () => {

                        const offer =
                            await prisma.dispatchOffer.findFirst({
                                where: {
                                    orderId,
                                    status: "PENDING",
                                    riderId: {
                                        not: firstOffer.riderId
                                    }
                                }
                            });

                        return offer ?? undefined;
                    }
                );

                expect(secondOffer.id)
                    .not.toBe(firstOffer.id);

                expect(secondOffer.riderId)
                    .not.toBe(firstOffer.riderId);

                const firstRider = actors.riders.find(
                    rider => rider.id === firstOffer.riderId
                );

                if (!firstRider) {
                    throw new Error(
                        `Unexpected first rider: ${firstOffer.riderId}`
                    );
                }

                const secondRider = actors.riders.find(
                    rider => rider.id === secondOffer.riderId
                );

                if (!secondRider) {
                    throw new Error(
                        `Unexpected second rider: ${secondOffer.riderId}`
                    );
                }

                console.log("Test rider IDs:",
                    actors.riders.map(rider => rider.id)
                );

                console.log("First offer rider:", firstOffer.riderId);

                console.log("Second offer rider:", secondOffer.riderId);
                const acceptedResponse = await acceptOffer(
                    secondRider,
                    secondOffer.id
                );

                expect(acceptedResponse.status).toBe(200);

            } finally {

                clearInterval(heartbeat);
            }
        }
    );

    afterAll(async () => {
        await prisma.$disconnect();
    });
});
