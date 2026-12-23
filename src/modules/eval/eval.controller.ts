import type { Request, Response, NextFunction } from "express";
import { EvalService } from "./eval.service.js";
import { createActorsSchema } from "./eval.validation.js";

const evalService = new EvalService();

export class EvalController {
    async createActors(
        req: Request,
        res: Response,
        next: NextFunction
    ) {
        try {
            const payload = createActorsSchema.parse(req.body);
            const actors = await evalService.createActors(payload)
            res.status(201).json(actors)
        } catch (err) {
            next(err)
        }
    }
}