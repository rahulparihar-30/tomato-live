import type { AuthPayload } from "../modules/auth/auth.types.ts";

declare global {
    namespace Express {
        interface Request {
            user?: AuthPayload;
        }
    }
}

export {};