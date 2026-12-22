import type { Request, Response } from "express";
import { AuthService } from "./auth.service.js";
import { registerSchema, loginSchema } from "./auth.validation.js";

const authService = new AuthService();

export class AuthController {
    async register(req: Request, res: Response) {
        let payload = registerSchema.parse(req.body)
        let result = await authService.register(payload)
        return res.status(201).json({
            success:true,
            data:result
        })
    }

    async login(req:Request, res:Response){
        let payload = loginSchema.parse(req.body)
        let result = await authService.login(payload)
        return res.status(200).json({
            success:true,
            data:result
        })
    }
}