import type { Request, Response, NextFunction } from "express";
import { success, ZodError } from "zod"
import { AppError } from "../utils/app-error.js";

export const errorHandler = (
    err: unknown,
    req: Request,
    res: Response,
    next: NextFunction
) => {
    if (res.headersSent) {
        return next(err)
    }

    if (err instanceof AppError) {
        return res.status(err.statusCode).json({
            success: false,
            error: {
                code: err.code,
                message: err.message
            }
        })
    }

    if (err instanceof ZodError) {
        return res.status(400).json({
            success: false,
            error: {
                code: "VALIDATION_ERROR",
                message: "Invalid request data",
                details: err.issues
            }
        })
    }
    if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") return res.status(400).json({ success: false, error: { code: "INVALID_JSON", message: "Malformed JSON" } });
    
    console.error(err)

    return res.status(500).json({
        success: false,
        error: {
            code: "INTERNAL_SERVER_ERROR",
            message: "Something went wrong"
        }
    })
}