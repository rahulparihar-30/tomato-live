
import {
    describe,
    it,
    expect
} from "vitest";

import { randomUUID } from "node:crypto";

import {
    createActors,
    createOrder
} from "../helpers/api.helper.js";

describe("Order idempotency", () => {

    it("creates only one order for 20 concurrent requests",
        async () => {

            const actors = await createActors(0);

            const customer = actors.customers[0];
            const restaurant = actors.restaurants[0];

            const key = randomUUID();

            const responses = await Promise.all(
                Array.from({ length: 20 }, () =>
                    createOrder(
                        customer,
                        restaurant.id,
                        key
                    )
                )
            );

            const created = responses.filter(
                response => response.status === 201
            );

            const existing = responses.filter(
                response => response.status === 200
            );

            expect(created.length).toBe(1);

            expect(existing.length).toBe(19);

            const orderIds = responses.map(
                response =>
                    response.body.order?.id ??
                    response.body.data?.id ??
                    response.body.id
            );

            expect(
                orderIds.every(
                    id => typeof id === "string"
                )
            ).toBe(true);

            expect(
                new Set(orderIds).size
            ).toBe(1);
        }
    );
});
