
import prisma from "../../database/prisma.js";
import {
    hashPassword,
    comparePassword
} from "../../utils/password.js";

import { generateToken } from "../../utils/jwt.js";
import { AppError } from "../../utils/app-error.js";
import { Prisma } from "../../generated/prisma/client.js";

import type {
    RegisterInput,
    LoginInput
} from "./auth.validation.js";

export class AuthService {

    async register(data: RegisterInput) {

        // 1. Check whether the user exists
        const existingUser = await prisma.user.findUnique({
            where: {
                email: data.email
            },
            select: {
                id: true
            }
        });

        if (existingUser) {
            throw new AppError(
                409,
                "DUPLICATE_USER",
                "User already exists."
            );
        }

        // 2. Hash password
        const passwordHash = await hashPassword(data.password);

        try {

            // 3. Create customer account
            const newUser = await prisma.user.create({
                data: {
                    name: data.name,
                    email: data.email,
                    passwordHash,
                    role: "CUSTOMER"
                },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true
                }
            });

            // 4. Generate JWT
            const token = generateToken(
                {
                    userId: newUser.id,
                    role: newUser.role
                }
            );

            // 5. Return safe user data
            return {
                user: newUser,
                token
            };

        } catch (error) {

            // Handle concurrent duplicate registrations
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === "P2002"
            ) {
                throw new AppError(
                    409,
                    "DUPLICATE_USER",
                    "User already exists."
                );
            }

            throw error;
        }
    }


    async login(data: LoginInput) {

        // 1. Find user by email
        const user = await prisma.user.findUnique({
            where: {
                email: data.email
            },
            select: {
                id: true,
                name: true,
                email: true,
                passwordHash: true,
                role: true,
                isActive: true,
                rider: {
                    select: {
                        id: true
                    }
                },
                restaurants: {
                    select: {
                        id: true
                    }
                }
            }
        });

        // 2. Check whether user exists and is active
        if (!user || !user.isActive) {
            throw new AppError(
                401,
                "INVALID_CREDENTIALS",
                "Invalid email or password."
            );
        }

        // 3. Verify password
        const isPasswordValid = await comparePassword(
            data.password,
            user.passwordHash
        );

        if (!isPasswordValid) {
            throw new AppError(
                401,
                "INVALID_CREDENTIALS",
                "Invalid email or password."
            );
        }

        // 4. Prepare JWT payload
        const payload = {
            userId: user.id,
            role: user.role,
            ...(user.rider && {
                riderId: user.rider.id
            }),
            restaurantIds: user.restaurants.map(
                restaurant => restaurant.id
            )
        };

        // 5. Generate JWT
        const token = generateToken(payload);

        // 6. Return safe user data
        return {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            },
            token
        };
    }

}
