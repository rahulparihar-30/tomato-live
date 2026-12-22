import express, { type Express, type Request, type Response } from "express"
import prisma from "./database/prisma.js"
import redis from "./config/redis.js"
import authRoutes from "./auth/auth.routes.js"
import cors from "cors"

const app: Express = express()
app.use(cors())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

app.get("/health/live", async (req: Request, res: Response) => {
    return res.status(200).json({
        status: "ok",
        service: "tomato-live",
        uptime: process.uptime(),
        timeStamp: new Date().toISOString()
    })
})

app.get("/health/ready", async (req: Request, res: Response) => {
    const startTime = performance.now()

    const [database, cache] = await Promise.allSettled([
        prisma.$queryRaw`SELECT 1`,
        redis.ping()
    ])

    const isDatabaseHealthy = database.status === "fulfilled";

    const isRedisHealthy = cache.status === "fulfilled" && cache.value === "PONG";

    const isHealthy = isDatabaseHealthy && isRedisHealthy;

    return res.status(isHealthy ? 200 : 503).json({
        status: isHealthy ? "healthy" : "unhealthy",
        service: "tomato-live",
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        responseTime: `${(performance.now() - startTime).toFixed(2)}ms`,
        dependencies: {
            postgresql: isDatabaseHealthy ? "up" : "down",
            redis: isRedisHealthy ? "up" : "down"
        }
    })
})

app.use("/api/auth", authRoutes);

export default app;