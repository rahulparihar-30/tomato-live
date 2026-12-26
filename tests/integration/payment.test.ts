import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, createActors, createOrder, updateOrderStatus } from "../helpers/api.helper.js";
import { generateSignature, sendPaymentWebhook } from "../helpers/payment.helper.js";
import prisma from "../../src/database/prisma.js";

async function setup() {
    const { customers: [customer], restaurants: [restaurant] } = await createActors(0);
    const order = await createOrder(customer, restaurant.id);
    expect(order.status).toBe(201);
    return { customer, restaurant, id: order.body.id as string };
}

describe("Payment callbacks", () => {
    it("verifies bytes and timestamp before parsing", async () => {
        const raw = "{ broken";
        const send = (signature: string) => api.post("/api/payments/webhook")
            .type("json").set("X-Signature", signature).send(raw);
        expect((await send(generateSignature(raw + " "))).status).toBe(401);
        expect((await send(generateSignature(raw, 1))).status).toBe(401);
        expect((await send(generateSignature(raw))).status).toBe(400);
        expect((await sendPaymentWebhook(randomUUID())).status).toBe(404);
    });

    it("requires payment, rolls back mismatches and processes concurrent retries once", async () => {
        const { id, restaurant } = await setup();
        const accept = () => updateOrderStatus(id, restaurant.token, "ACCEPTED");
        expect((await accept()).body.error.code).toBe("PAYMENT_REQUIRED");
        const event = randomUUID();
        expect((await sendPaymentWebhook(id, 123, event)).status).toBe(409);
        const results = await Promise.all(Array.from({ length: 20 }, () => sendPaymentWebhook(id, 456, event)));
        expect(results.every(r => r.status === 200)).toBe(true);
        expect(results.filter(r => r.body.duplicate === false)).toHaveLength(1);
        expect((await sendPaymentWebhook(id, 456, event, "payment.failed")).status).toBe(409);
        expect((await sendPaymentWebhook(id, 456, randomUUID(), "payment.failed")).status).toBe(200);
        expect((await accept()).status).toBe(200);
    });

    it("handles cancellation and payment in either order and never revives refunded payments", async () => {
        const { id, customer } = await setup();
        const callback = (type: string) => sendPaymentWebhook(id, 456, randomUUID(), type);
        expect((await callback("payment.refunded")).status).toBe(409);
        expect((await callback("payment.failed")).status).toBe(200);
        const results = await Promise.all([updateOrderStatus(id, customer.token, "CANCELLED"),
            callback("payment.succeeded"), callback("payment.succeeded")]);
        expect(results.map(r => r.status)).toEqual([200, 200, 200]);
        const where = { aggregateId: id, eventType: "REFUND_REQUESTED" };
        expect(await prisma.outboxEvent.count({ where })).toBe(1);
        expect((await callback("payment.refunded")).status).toBe(200);
        await callback("payment.succeeded");
        expect((await prisma.payment.findUniqueOrThrow({ where: { orderId: id } })).status).toBe("REFUNDED");
        expect(await prisma.outboxEvent.count({ where: { ...where, status: "PROCESSED" } })).toBe(1);
    });
});
