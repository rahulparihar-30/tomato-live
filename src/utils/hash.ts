import { createHash } from "node:crypto";

export function generateHash(data: string): string {
    return createHash("sha256").update(data).digest("hex")
}