
import request from "supertest";
import { randomUUID } from "node:crypto";
import prisma from "../../src/database/prisma.js";
import { expect } from "vitest";

export const api = request(
    process.env.TEST_API_URL ||
    "http://localhost:5000"
);

export interface RiderActor {
    id: string;
    token: string;
    capacity: number;
}

export interface Actor {
    id: string;
    token: string;
}

export interface Actors {
    riders: RiderActor[];
    restaurants: Actor[];
    customers: Actor[];
}

export async function createActors(
    riders = 3,
    restaurants = 1,
    customers = 1,
    capacity = 2,
    near = {
        lat: 12.9116,
        lng: 77.6389
    }
): Promise<Actors> {

    const response = await api
        .post("/api/eval/actors")
        .send({
            riders,
            restaurants,
            customers,
            near,
            rider_capacity: capacity
        });

    if (
        response.status !== 201 &&
        response.status !== 200
    ) {
        throw new Error(
            JSON.stringify(response.body)
        );
    }

    return response.body;
}


export async function updateLocation(
    rider: RiderActor,
    lat = 12.9116,
    lng = 77.6389
) {

    const response = await api
        .post(`/api/riders/${rider.id}/location`)
        .set("Authorization", `Bearer ${rider.token}`)
        .send({ lat, lng });

    if (response.status !== 200) {
        throw new Error(JSON.stringify(response.body));
    }

    return response;
}


export async function createOrder(
    customer: Actor,
    restaurantId: string,
    idempotencyKey = randomUUID()
) {

    return api
        .post("/api/orders")
        .set(
            "Authorization",
            `Bearer ${customer.token}`
        )
        .set("Idempotency-Key", idempotencyKey)
        .send({
            restaurantId,
            total: 456,
            deliveryLatitude: 12.9180,
            deliveryLongitude: 77.6450
        });
}


export async function updateOrderStatus(
    orderId: string,
    token: string,
    status: string
) {

    return api
        .post(`/api/orders/${orderId}/status`)
        .set("Authorization", `Bearer ${token}`)
        .send({ status });
}


export async function getOffers(
    rider: RiderActor
) {

    const response = await api
        .get(`/api/riders/${rider.id}/offers`)
        .set("Authorization", `Bearer ${rider.token}`);

    if (response.status !== 200) {
        throw new Error(JSON.stringify(response.body));
    }

    return response.body.offers as {
        offer_id: string;
        order_id: string;
    }[];
}


export async function acceptOffer(
    rider: RiderActor,
    offerId: string
) {

    return api
        .post(
            `/api/riders/${rider.id}/offers/${offerId}/accept`
        )
        .set(
            "Authorization",
            `Bearer ${rider.token}`
        );
}


export async function waitFor<T>(
    callback: () => Promise<T | undefined>,
    timeoutMs = 15000,
    intervalMs = 250
): Promise<T> {

    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {

        const result = await callback();

        if (result !== undefined) {
            return result;
        }

        await new Promise(resolve =>
            setTimeout(resolve, intervalMs)
        );
    }

    throw new Error("Condition timed out");
}


export async function createReadyOrder(
    customer: Actor,
    restaurant: Actor
): Promise<string> {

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

    const { sendPaymentWebhook } = await import("./payment.helper.js");
    expect((await sendPaymentWebhook(orderId)).status).toBe(200);

    const accepted = await updateOrderStatus(
        orderId,
        restaurant.token,
        "ACCEPTED"
    );

    expect(accepted.status).toBe(200);

    const ready = await updateOrderStatus(
        orderId,
        restaurant.token,
        "READY"
    );

    expect(ready.status).toBe(200);

    return orderId;
}
