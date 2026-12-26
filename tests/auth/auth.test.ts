import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { api } from "../helpers/api.helper.js";

it("registers and authenticates customers without allowing role selection", async () => {
    const credentials = { email: randomUUID() + "@example.test", password: randomUUID() };
    const input = { name: "Test Customer", ...credentials };
    await api.post("/api/auth/register").send({ ...input, role: "ADMIN" }).expect(400);
    const registration = await api.post("/api/auth/register").send(input).expect(201);
    expect(registration.body.data.user.role).toBe("CUSTOMER");
    expect(registration.body.data.user.passwordHash).toBeUndefined();
    await api.post("/api/auth/register").send(input).expect(409);
    const login = await api.post("/api/auth/login").send(credentials).expect(200);
    expect(login.body.data.token).toEqual(expect.any(String));
    await api.get("/api/orders/" + randomUUID()).expect(401);
});
