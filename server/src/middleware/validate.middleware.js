import { AppError } from "../errors/app-error.js";

export function validateJson(parse) {
    return (req, res, next) => {
        if (!req.is("application/json")) {
            throw new AppError(
                415,
                "UNSUPPORTED_BODY",
                "Send an application/json request body.",
            );
        }
        res.locals.input = parse(req.body);
        next();
    };
}

export function validateQuery(parse) {
    return (req, res, next) => {
        res.locals.input = parse(req.query);
        next();
    };
}
