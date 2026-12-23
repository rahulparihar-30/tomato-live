import { Redis } from "ioredis";
import "dotenv/config";

const redis = new Redis(
    process.env.REDIS_URL || "redis://localhost:6379"
);

redis.on("connect", () => {
    console.log("Redis connected");
});

redis.on("ready", () => {
    console.log("Redis ready to accept commands");
});

redis.on("error", (error) => {
    console.error("Redis connection error:", error.message);
});

redis.on("close", () => {
    console.log("Redis connection closed");
});

export default redis;