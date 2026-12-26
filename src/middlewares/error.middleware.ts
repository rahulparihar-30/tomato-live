import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod"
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
    
    if (err instanceof Error && "status" in err && (err.status === 413 || err.status === 415)) {
        return res.status(err.status).json({ success: false, error: {
            code: err.status === 413 ? "BODY_TOO_LARGE" : "UNSUPPORTED_ENCODING",
            message: err.status === 413 ? "Request body is too large." : "Unsupported request encoding."
        } });
    }
    console.error(err)

    return res.status(500).json({
        success: false,
        error: {
            code: "INTERNAL_SERVER_ERROR",
            message: "Something went wrong"
        }
    })
}