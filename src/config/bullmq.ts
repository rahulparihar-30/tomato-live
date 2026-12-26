import { Redis as IORedis } from "ioredis";
import "dotenv/config";

export const bullmqConnection = new IORedis(
    process.env.REDIS_URL || "redis://localhost:6379", {
    maxRetriesPerRequest: null
}
)