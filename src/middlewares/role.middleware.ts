import type { Request, Response, NextFunction } from "express";
import type { Role } from "../generated/prisma/enums.js";
import { AppError } from "../utils/app-error.js";

export const authorize = (...roles: Role[]) => {
    return (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        if (!req.user) {
            return next(
                new AppError(401, "UNAUTHORIZED", "Authentication required")
            )
        }

        if (!roles.includes(req.user.role)) {
            return next(
                new AppError(403, "FORBIDDEN", "Insufficient permissions")
            )
        }
        return next();
    }
}