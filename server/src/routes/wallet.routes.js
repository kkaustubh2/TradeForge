import { Router } from "express";
import { roles } from "../constants/role.constants.js";
import { createWalletController } from "../controllers/wallet.controller.js";
import {
    authenticate,
    requireAuthTransport,
} from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { validateQuery } from "../middleware/validate.middleware.js";
import { validateWalletHistory } from "../validators/wallet.validator.js";

export function createWalletRouter(wallet, auth) {
    const router = Router();
    const controller = createWalletController(wallet);
    router.use(
        requireAuthTransport(auth.config.allowLocalHttp),
        authenticate(auth.service),
        requireRole(roles.USER, roles.ADMIN),
    );
    router.get("/", controller.get);
    router.get(
        "/transactions",
        validateQuery(validateWalletHistory),
        controller.history,
    );
    return router;
}
