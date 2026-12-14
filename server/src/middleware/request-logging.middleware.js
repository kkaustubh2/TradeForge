import { performance } from "node:perf_hooks";

export function requestLogging(logger) {
    return (req, res, next) => {
        const start = performance.now();

        res.once("close", () => {
            const fields = {
                requestId: req.id,
                method: req.method,
                status: res.headersSent ? res.statusCode : null,
                durationMs: Math.round(performance.now() - start),
            };
            if (res.writableFinished) {
                logger.info("http_request", fields);
            } else {
                logger.warn("http_request_aborted", fields);
            }
        });
        next();
    };
}
