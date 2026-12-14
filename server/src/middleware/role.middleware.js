import { AppError } from "../errors/app-error.js";

export function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!allowedRoles.includes(res.locals.user?.role)) {
            throw new AppError(
                403,
                "FORBIDDEN",
                "This account does not have access.",
            );
        }
        next();
    };
}
