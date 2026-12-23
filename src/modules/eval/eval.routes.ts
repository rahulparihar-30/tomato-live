import { Router } from "express";
import { EvalController } from "./eval.controller.js";

const router = Router()
const evalController = new EvalController()

router.post("/actors", evalController.createActors);
export default router;