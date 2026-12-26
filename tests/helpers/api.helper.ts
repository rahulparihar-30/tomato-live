
import request from "supertest";
import { randomUUID } from "node:crypto";
import prisma from "../../src/database/prisma.js";
import { expect } from "vitest";

export const api = request(
    process.env.TEST_API_URL ||
    "http://localhost:5000"
);
