import { AppError } from "../errors/app-error.js";

const bodyErrors = new Map([
    [
        "entity.parse.failed",
        new AppError(400, "INVALID_JSON", "Malformed JSON request body."),
    ],
    [
        "entity.too.large",
        new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large."),
    ],
    [
        "encoding.unsupported",
        new AppError(
            415,
            "UNSUPPORTED_BODY",
            "Unsupported request body encoding.",
        ),
    ],
    [
        "charset.unsupported",
        new AppError(
            415,
            "UNSUPPORTED_BODY",
            "Unsupported request body charset.",
        ),
    ],
    [
        "request.aborted",
        new AppError(
            400,
            "INVALID_BODY",
            "The request body could not be read.",
        ),
    ],
    [
        "request.size.invalid",
        new AppError(
            400,
            "INVALID_BODY",
            "The request body has an invalid size.",
        ),
    ],
]);

const internalError = new AppError(
    500,
    "INTERNAL_ERROR",
    "Internal server error.",
);

export function errorHandler(logger) {
    return (error, req, res, next) => {
        const publicError =
            error instanceof AppError
                ? error
                : (bodyErrors.get(error?.type) ?? internalError);
        const { status, code, message } = publicError;

        if (status >= 500 && status !== 503) {
            logger.error("http_error", { requestId: req.id, status, code });
        }
        if (res.headersSent) {
            return next(internalError);
        }
        return res
            .status(status)
            .json({ error: { code, message, requestId: req.id } });
    };
}
