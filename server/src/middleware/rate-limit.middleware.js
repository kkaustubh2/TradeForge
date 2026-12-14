import { createHmac } from "node:crypto";
import { AppError } from "../errors/app-error.js";

export function createAuthRateLimiter({ valkey, prefix, jwtKey, logger }) {
    const rateLimitKey = createHmac("sha256", jwtKey)
        .update("tradeforge:auth:rate-limit")
        .digest();
    return function limit({
        bucket,
        maximum,
        windowMs,
        identify = (req) => req.ip,
    }) {
        return async (req, res, next) => {
            const digest = createHmac("sha256", rateLimitKey)
                .update(identify(req, res))
                .digest("hex");
            let counter;
            try {
                counter = await valkey.incrementRateLimit(
                    `${prefix}:${bucket}:${digest}`,
                    windowMs,
                );
            } catch {
                logger.warn("auth_rate_limit_unavailable", {
                    requestId: req.id,
                });
                throw new AppError(
                    503,
                    "SERVICE_UNAVAILABLE",
                    "Service is unavailable.",
                );
            }

            if (counter.count > maximum) {
                res.set(
                    "Retry-After",
                    String(Math.max(1, Math.ceil(counter.ttlMs / 1_000))),
                );
                throw new AppError(
                    429,
                    "RATE_LIMITED",
                    "Too many authentication requests. Try again later.",
                );
            }
            next();
        };
    };
}
