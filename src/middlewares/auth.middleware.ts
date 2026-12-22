import type { Request, Response, NextFunction } from "express";
import { verifyToken } from "../utils/jwt.js";
import { AppError } from "../utils/app-error.js";

export const authenticate = (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return next(
            new AppError(401, "UNAUTHORIZED", "Authentication required")
        )
    }

    const [scheme, token] = authHeader.split(" ");
    if (scheme !== "Bearer" || !token) {
        return next(
            new AppError(401, "INVALID_TOKEN", "Invalide authorization header")
        )
    }

    try {
        req.user = verifyToken(token);
        return next();
    } catch (err) {
        return next(
            new AppError(401, "INVALID_TOKEN", "Invalid or expired token")
        )
    }
}