import jwt from "jsonwebtoken"
import type { SignOptions } from "jsonwebtoken"
import type { AuthPayload } from "../modules/auth/auth.types.js"

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
}

const expiresIn = (process.env.JWT_EXPIRES_IN || "24h") as SignOptions["expiresIn"];

export const generateToken = (payload: AuthPayload): string => {
    return jwt.sign(payload, JWT_SECRET, {
        algorithm: "HS256",
        expiresIn
    })
}

export const verifyToken = (token: string): AuthPayload => {
    return jwt.verify(token, JWT_SECRET, {
        algorithms: ["HS256"]
    }) as AuthPayload;
}