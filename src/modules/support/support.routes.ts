import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { authorize } from "../../middlewares/role.middleware.js";
import redis from "../../config/redis.js";
import { AppError } from "../../utils/app-error.js";
import { answerQuestion } from "./support.service.js";

const router = Router();
const question = z.string().trim().min(1).max(500);
const ask = z.union([
    z.object({ orderId: z.uuid(), question }).strict(),
    z.object({ order_id: z.uuid(), question }).strict()
        .transform(({ order_id, question }) => ({ orderId: order_id, question }))
]);

router.post("/ask", authenticate, authorize("CUSTOMER", "ADMIN"), async (req, res) => {
    const actor = req.user!;
    const input = ask.parse(req.body);
    const key = `support:${actor.userId}:${Math.floor(Date.now() / 60000)}`;
    const counts = await redis.multi().incr(key).expire(key, 65).exec();
    if (!counts || counts[0][0]) throw new AppError(503, "LIMIT_UNAVAILABLE", "Try again shortly.");
    if (Number(counts[0][1]) > 30) {
        res.set("Retry-After", String(60 - Math.floor(Date.now() / 1000) % 60));
        throw new AppError(429, "RATE_LIMITED", "Limit of 30 questions per minute.");
    }
    res.json(await answerQuestion(actor, input.orderId, input.question));
});
export default router;
