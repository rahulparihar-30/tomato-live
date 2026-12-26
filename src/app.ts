import swagger from "swagger-ui-express";
import { openapi } from "./openapi.js";
import supportRoutes from "./modules/support/support.routes.js";
import express, { type Express, type Request, type Response } from "express"
import prisma from "./database/prisma.js"
import redis from "./config/redis.js"
import cors from "cors"

import { errorHandler } from "./middlewares/error.middleware.js";


import authRoutes from "./modules/auth/auth.routes.js"
import evalRoutes from "./modules/eval/eval.routes.js"
import orderRoutes from "./modules/orders/order.routes.js"
import riderRoutes from "./modules/riders/rider.routes.js"
import paymentRoutes from "./modules/payments/payment.routes.js";

const app: Express = express()
app.use(cors())
app.get("/", (_req, res) => res.redirect("/docs/"));
app.get("/openapi.json", (_req, res) => res.json(openapi));
app.use("/docs", swagger.serve, swagger.setup(openapi));
app.use("/api/payments", paymentRoutes);
app.use(express.json({ limit: "100kb" }));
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

//Auth Routes
app.use("/api/auth", authRoutes);

//Eval Routes
if (process.env.ENABLE_EVAL_ENDPOINTS == "true") {
    app.use("/api/eval", evalRoutes);

}

//Order Routes
app.use("/api/orders", orderRoutes);
//Rider Routes
app.use("/api/riders", riderRoutes);
app.use("/api/support", supportRoutes);
app.use((_req, res) => res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "Route not found." } }));
app.use(errorHandler);
export default app;