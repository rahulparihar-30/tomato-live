import redis from "./redis.js";

export const redisPublisher = redis.duplicate();

export const redisSubscriber = redis.duplicate();

redisPublisher.on("error", error => {
    console.error("[Redis Publisher]", error);
});

redisSubscriber.on("error", error => {
    console.error("[Redis Subscriber]", error);
});

redisPublisher.on("ready", () => {
    console.log("[Redis Publisher] Ready");
});

redisSubscriber.on("ready", () => {
    console.log("[Redis Subscriber] Ready");
});