import "dotenv/config";
import { randomUUID, createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const base = process.env.TEST_API_URL || "http://localhost:5000";
const secret = process.env.PAYMENT_WEBHOOK_SECRET;
if (!secret) throw new Error("Configure PAYMENT_WEBHOOK_SECRET first.");
const count = Number(process.env.SIM_ORDERS || 200);
const size = Number(process.env.SIM_RIDERS || 100);
if (![size, count].every(n => Number.isInteger(n) && n >= 1 && n <= 1000)) {
    throw new Error("Choose between 1 and 1000 orders and riders.");
}

async function request(path, actor, data, headers = {}) {
    const response = await fetch(base + "/api" + path, {
        method: data ? "POST" : "GET", signal: AbortSignal.timeout(30000),
        headers: { "Content-Type": "application/json", ...headers,
            ...(actor && { Authorization: "Bearer " + actor.token }) },
        body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(path + " " + response.status + " " + JSON.stringify(result.error));
    return result;
}

async function pool(items, fn) {
    const queue = items.entries();
    await Promise.all(Array.from({ length: Math.min(12, items.length) }, async () => {
        for (const [index, item] of queue) await fn(item, index);
    }));
}

const started = Date.now();
const near = { lat: 26.91 + Math.random() * 5, lng: 75.78 };
const { riders, customers, restaurants } = await request("/eval/actors", null, {
    riders: size, customers: count, restaurants: Math.min(25, count), rider_capacity: 2, near
});
const orders = new Set();
const assigned = new Map();
const status = (id, actor, status) => request("/orders/" + id + "/status", actor, { status });
let tick = 0;
function move() {
    tick++;
    return pool(riders, (rider, i) => {
        const a = i * 2.4 + tick * 0.05;
        const radius = 0.009 * Math.sqrt((i + 1) / size);
        return request("/riders/" + rider.id + "/location", rider, {
            lat: near.lat + radius * Math.sin(a), lng: near.lng + radius * Math.cos(a)
        });
    });
}

await move();
let movementError;
let moving = false;
const timer = setInterval(async () => {
    if (moving) return;
    moving = true;
    try { await move(); } catch (error) { movementError = error; } finally { moving = false; }
}, 5000);
try {
    await pool(customers, async (customer, i) => {
        const restaurant = restaurants[i % restaurants.length];
        const { id } = await request("/orders", customer, {
            restaurantId: restaurant.id, total: 456,
            deliveryLatitude: near.lat + 0.003, deliveryLongitude: near.lng + 0.002
        }, { "Idempotency-Key": randomUUID() });
        orders.add(id);
        const payment = { id: randomUUID(), type: "payment.succeeded", data: { order_id: id, amount: 456 } };
        const t = Math.floor(Date.now() / 1000);
        const signature = createHmac("sha256", secret).update(t + "." + JSON.stringify(payment)).digest("hex");
        await request("/payments/webhook", null, payment, { "X-Signature": "t=" + t + ",v1=" + signature });
        await status(id, restaurant, "ACCEPTED");
        await status(id, restaurant, "READY");
    });
    const deadline = Date.now() + 120000;
    while (assigned.size < count && Date.now() < deadline) {
        if (movementError) throw movementError;
        await pool(riders, async rider => {
            const path = "/riders/" + rider.id + "/offers";
            const { offers } = await request(path, rider);
            for (const { offer_id, order_id } of offers) {
                if (!orders.has(order_id)) continue;
                await request(path + "/" + offer_id + "/accept", rider, {});
                if (assigned.has(order_id)) throw new Error("Double assignment " + order_id);
                assigned.set(order_id, rider.id);
                await status(order_id, rider, "PICKED_UP");
                await status(order_id, rider, "DELIVERED");
            }
        });
        if (assigned.size < count) await sleep(1000);
    }
    if (movementError) throw movementError;
    console.log({ riders: size, orders: orders.size, delivered: assigned.size, movementRounds: tick,
        distinctRiders: new Set(assigned.values()).size, elapsedSeconds: (Date.now() - started) / 1000 });
    if (assigned.size !== count) throw new Error("Delivery timeout");
} finally {
    clearInterval(timer);
}
