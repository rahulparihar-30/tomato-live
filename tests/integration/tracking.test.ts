import { sendPaymentWebhook } from "../helpers/payment.helper.js";

import {
    describe,
    it,
    expect,
    afterAll
} from "vitest";

import prisma from "../../src/database/prisma.js";

import {
    api,
    createActors,
    createOrder,
    updateLocation,
    updateOrderStatus,
    getOffers,
    acceptOffer,
    waitFor
} from "../helpers/api.helper.js";

import { SSEClient } from "../helpers/sse.helpers.js";


describe("Real-time order tracking", () => {

    afterAll(async () => {

        await prisma.$disconnect();
    });


    it("streams assignment, movement, status and delivery",
        async () => {

            const near = {
                lat: 17.3850,
                lng: 78.4867
            };

            const actors = await createActors(
                1,
                1,
                1,
                2,
                near
            );

            const rider = actors.riders[0]!;

            const restaurant = actors.restaurants[0]!;

            const customer = actors.customers[0]!;

            const client = new SSEClient();

            let heartbeat:
                ReturnType<typeof setInterval> | undefined;

            let currentLocation = {
                lat: 17.3851,
                lng: 78.4868
            };

            try {

                // 1. Initialize rider location.
                await updateLocation(
                    rider,
                    currentLocation.lat,
                    currentLocation.lng
                );

                heartbeat = setInterval(() => {

                    void updateLocation(
                        rider,
                        currentLocation.lat,
                        currentLocation.lng
                    ).catch(console.error);

                }, 5000);


                // 2. Create an order.
                const response = await createOrder(
                    customer,
                    restaurant.id
                );

                expect(response.status).toBe(201);

                const orderId =
                    response.body.order?.id ??
                    response.body.data?.id ??
                    response.body.id;

                expect(typeof orderId).toBe("string");


                // Keep delivery coordinates in the same region.
                // Test fixture only.
                await prisma.order.update({
                    where: { id: orderId },
                    data: {
                        deliveryLatitude: 17.3950,
                        deliveryLongitude: 78.4967
                    }
                });


                // 3. Connect before assigning the rider.
                await client.connect(
                    orderId,
                    customer.token
                );


                // 4. Verify initial snapshot.
                const initial = await client.waitForEvent(
                    event => event.event === "snapshot"
                );

                expect(initial.data.orderId).toBe(orderId);

                expect(initial.data.status).toBe("PLACED");

                expect(initial.data.riderId).toBeNull();

                expect(initial.data.etaMinutes).toBeNull();


                // 5. Mark payment as successful.
                expect((await sendPaymentWebhook(orderId)).status).toBe(200);


                // 6. Restaurant accepts order.
                const accepted = await updateOrderStatus(
                    orderId,
                    restaurant.token,
                    "ACCEPTED"
                );

                expect(accepted.status).toBe(200);

                await client.waitForEvent(
                    event =>
                        event.event === "status" &&
                        event.data.status === "ACCEPTED"
                );


                // 7. Mark order READY.
                const ready = await updateOrderStatus(
                    orderId,
                    restaurant.token,
                    "READY"
                );

                expect(ready.status).toBe(200);

                await client.waitForEvent(
                    event =>
                        event.event === "status" &&
                        event.data.status === "READY"
                );


                // 8. Wait for dispatch offer.
                const offer = await waitFor(async () => {

                    const offers = await getOffers(rider);

                    return offers.find(
                        offer => offer.order_id === orderId
                    );

                }, 20000);


                // 9. Rider accepts offer.
                const assignment = await acceptOffer(
                    rider,
                    offer.offer_id
                );

                expect(assignment.status).toBe(200);


                // 10. Verify assignment event.
                const assigned = await client.waitForEvent(
                    event =>
                        event.event === "status" &&
                        event.data.riderId === rider.id
                );

                expect(assigned.data.riderOnline).toBe(true);

                expect(
                    assigned.data.etaMinutes
                ).toBeGreaterThan(0);


                // 11. Move rider.
                currentLocation = {
                    lat: 17.3860,
                    lng: 78.4875
                };

                await updateLocation(
                    rider,
                    currentLocation.lat,
                    currentLocation.lng
                );


                // 12. Verify live coordinates.
                const movement = await client.waitForEvent(
                    event =>
                        event.event === "location" &&
                        event.data.riderLocation?.lat ===
                            currentLocation.lat &&
                        event.data.riderLocation?.lng ===
                            currentLocation.lng
                );

                expect(
                    movement.data.riderLocation?.lat
                ).toBeCloseTo(currentLocation.lat, 4);

                expect(
                    movement.data.riderLocation?.lng
                ).toBeCloseTo(currentLocation.lng, 4);


                // 13. Pick up order.
                const pickup = await updateOrderStatus(
                    orderId,
                    rider.token,
                    "PICKED_UP"
                );

                expect(pickup.status).toBe(200);

                const pickedUp = await client.waitForEvent(
                    event =>
                        event.event === "status" &&
                        event.data.status === "PICKED_UP"
                );

                expect(
                    pickedUp.data.etaMinutes
                ).toBeGreaterThan(0);


                // 14. Move rider closer to customer.
                currentLocation = {
                    lat: 17.3949,
                    lng: 78.4966
                };

                await updateLocation(
                    rider,
                    currentLocation.lat,
                    currentLocation.lng
                );

                const approaching =
                    await client.waitForEvent(
                        event =>
                            event.event === "location" &&
                            event.data.status === "PICKED_UP" &&
                            event.data.riderLocation?.lat ===
                                currentLocation.lat &&
                            event.data.riderLocation?.lng ===
                                currentLocation.lng
                    );

                expect(
                    approaching.data.distanceKm
                ).not.toBeNull();

                expect(
                    approaching.data.distanceKm!
                ).toBeLessThan(
                    pickedUp.data.distanceKm!
                );

                expect(
                    approaching.data.etaMinutes!
                ).toBeLessThanOrEqual(
                    pickedUp.data.etaMinutes!
                );


                // 15. Deliver order.
                const delivery = await updateOrderStatus(
                    orderId,
                    rider.token,
                    "DELIVERED"
                );

                expect(delivery.status).toBe(200);


                // 16. Verify final event.
                const delivered =
                    await client.waitForEvent(
                        event =>
                            event.data.status === "DELIVERED"
                    );

                expect(delivered.data.etaMinutes).toBe(0);

                expect(delivered.data.distanceKm).toBe(0);

                expect(delivered.data.riderLocation).toBeNull();


                // 17. Verify automatic stream closure.
                await client.waitForClose();


                // 18. Verify rider capacity released.
                const updatedRider =
                    await prisma.rider.findUniqueOrThrow({
                        where: {
                            id: rider.id
                        }
                    });

                expect(updatedRider.activeOrders).toBe(0);

            } finally {

                if (heartbeat) {
                    clearInterval(heartbeat);
                }

                await client.close();
            }

        }, 120000);


    it("rejects tracking without authentication",
        async () => {

            const response = await api.get(
                "/api/orders/00000000-0000-4000-8000-000000000001/track"
            );

            expect(response.status).toBe(401);
        }
    );


    it("prevents customers from tracking another customer's order",
        async () => {

            const actors = await createActors(
                0,
                1,
                2,
                2
            );

            const owner = actors.customers[0]!;

            const otherCustomer = actors.customers[1]!;

            const restaurant = actors.restaurants[0]!;

            const created = await createOrder(
                owner,
                restaurant.id
            );

            expect(created.status).toBe(201);

            const orderId =
                created.body.order?.id ??
                created.body.data?.id ??
                created.body.id;

            expect(typeof orderId).toBe("string");

            const response = await api
                .get(`/api/orders/${orderId}/track`)
                .set(
                    "Authorization",
                    `Bearer ${otherCustomer.token}`
                )
                .timeout({
                    response: 5000,
                    deadline: 10000
                });

            expect(response.status).toBe(403);
        }
    );

});
