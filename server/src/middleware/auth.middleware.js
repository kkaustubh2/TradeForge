import { isLoopback } from "../config/auth.js";
import { AppError } from "../errors/app-error.js";
import { invalidToken } from "../errors/auth.errors.js";

export function requireAuthTransport(allowLocalHttp) {
    return (req, res, next) => {
        res.set("Cache-Control", "no-store");
        const directLoopback =
            allowLocalHttp &&
            isLoopback(req.socket.remoteAddress) &&
            /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(
                req.get("Host") ?? "",
            ) &&
            ![
                "Forwarded",
                "X-Forwarded-For",
                "X-Forwarded-Host",
                "X-Forwarded-Proto",
            ].some((name) => req.get(name));
        if (!req.secure && !directLoopback) {
            throw new AppError(
                403,
                "SECURE_TRANSPORT_REQUIRED",
                "Authentication requires HTTPS.",
            );
        }
        next();
    };
}

function readBearerToken(req) {
    const authorization = req.get("Authorization") ?? "";
    const match = /^Bearer ([A-Za-z0-9_.-]{1,4096})$/i.exec(authorization);
    if (!match) throw invalidToken();
    return match[1];
}

export function requireBearerToken(req, res, next) {
    res.locals.token = readBearerToken(req);
    next();
}

export function authenticate(authService) {
    return async (req, res, next) => {
        try {
            res.locals.user = await authService.authenticate(
                readBearerToken(req),
            );
        } catch (error) {
            if (error.code === "INVALID_TOKEN")
                res.set("WWW-Authenticate", "Bearer");
            throw error;
        }
        next();
    };
}
