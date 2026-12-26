import { test, vi } from "vitest";
vi.mock("../src/modules/tracking/tracking-pubsub.service.js", () => ({ trackingPubSubService: { publishOrderStatus: vi.fn() } }));
import assert from "node:assert/strict";
import prisma from "../src/database/prisma.ts";
import { OrderService } from "../src/modules/orders/order.service.ts";

test("ACCEPTED to READY emits an outbox event", async () => {
    const events = [];
    const order = { id: "order-1", status: "ACCEPTED", restaurantId: "rest-1", restaurant: { userId: "owner-1" }, rider: null, payment: { status: "SUCCEEDED" } };
    const tx = { $queryRaw: async () => [], order: { findUniqueOrThrow: async () => order, findUnique: async () => order, updateMany: async (args) => { events.push(["update", args]); return { count: 1 }; } }, orderEvent: { create: async (args) => events.push(["history", args]) }, outboxEvent: { create: async (args) => events.push(["outbox", args]) } };
    const original = prisma.$transaction;
    prisma.$transaction = async (fn) => fn(tx);
    try {
        await new OrderService().updateOrderStatus("order-1", { userId: "owner-1", role: "RESTAURANT" }, { status: "READY" });
        assert.deepEqual(events.map(([type]) => type), ["update", "history", "outbox"]);
        assert.equal(events[0][1].data.status, "READY");
        assert.deepEqual(events[2][1].data, { eventType: "ORDER_READY", aggregateId: "order-1", payload: { orderId: "order-1", restaurantId: "rest-1" }, status: "PENDING" });
        order.status = "CANCELLED";
        events.length = 0;
        await assert.rejects(() => new OrderService().updateOrderStatus("order-1", { userId: "owner-1", role: "RESTAURANT" }, { status: "READY" }));
        assert.deepEqual(events, []);
    } finally {
        prisma.$transaction = original;
        await prisma.$disconnect();
    }
})