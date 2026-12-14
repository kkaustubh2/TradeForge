import { AppError } from "../errors/app-error.js";

export function createHealthController(healthService) {
    return {
        liveness(req, res) {
            res.set("Cache-Control", "no-store").json({ status: "ok" });
        },
        async readiness(req, res) {
            res.set("Cache-Control", "no-store");
            if (!(await healthService.isReady())) {
                throw new AppError(
                    503,
                    "SERVICE_UNAVAILABLE",
                    "Service is unavailable.",
                );
            }
            res.json({ status: "ready" });
        },
    };
}
