import { Router } from "express";
import { roles } from "../constants/role.constants.js";
import { createAuthController } from "../controllers/auth.controller.js";
import {
    authenticate,
    requireAuthTransport,
    requireBearerToken,
} from "../middleware/auth.middleware.js";
import { createAuthRateLimiter } from "../middleware/rate-limit.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { validateJson } from "../middleware/validate.middleware.js";
import {
    validateLogin,
    validateRegistration,
} from "../validators/auth.validator.js";

export function createAuthRouter({ service, config, valkey, logger }) {
    const router = Router();
    const controller = createAuthController(service);
    const limit = createAuthRateLimiter({
        valkey,
        prefix: config.rateLimitPrefix,
        jwtKey: config.jwtKey,
        logger,
    });
    const minute = 60_000;

    router.use(requireAuthTransport(config.allowLocalHttp));
    router.post(
        "/register",
        limit({ bucket: "register", maximum: 10, windowMs: minute }),
        validateJson(validateRegistration),
        controller.register,
    );
    router.post(
        "/login",
        limit({ bucket: "login-ip", maximum: 30, windowMs: minute }),
        validateJson(validateLogin),
        limit({
            bucket: "login-email",
            maximum: 10,
            windowMs: 15 * minute,
            identify: (req, res) => res.locals.input.email,
        }),
        controller.login,
    );
    router.post(
        "/refresh",
        limit({ bucket: "refresh", maximum: 60, windowMs: minute }),
        requireBearerToken,
        controller.refresh,
    );
    router.post(
        "/logout",
        limit({ bucket: "logout", maximum: 60, windowMs: minute }),
        requireBearerToken,
        controller.logout,
    );
    router.get(
        "/me",
        authenticate(service),
        requireRole(roles.USER, roles.ADMIN),
        controller.profile,
    );
    return router;
}
