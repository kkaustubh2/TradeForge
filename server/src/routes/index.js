import { Router } from "express";
import { createAuthRouter } from "./auth.routes.js";
import { createHealthRouter } from "./health.routes.js";
import { createWalletRouter } from "./wallet.routes.js";

export function createApiRouter(healthService, auth, wallet) {
    const router = Router().use(createHealthRouter(healthService));
    if (auth) router.use("/v1/auth", createAuthRouter(auth));
    if (auth && wallet)
        router.use("/v1/wallet", createWalletRouter(wallet, auth));
    return router;
}
