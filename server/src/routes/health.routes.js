import { Router } from "express";
import { createHealthController } from "../controllers/health.controller.js";

export function createHealthRouter(healthService) {
    const router = Router();
    const controller = createHealthController(healthService);

    router.get("/health", controller.liveness);
    router.get("/ready", controller.readiness);
    return router;
}
