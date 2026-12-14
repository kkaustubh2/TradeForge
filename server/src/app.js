import express from "express";
import helmet from "helmet";
import { isLoopback } from "./config/auth.js";
import { errorHandler } from "./middleware/error.middleware.js";
import { notFound } from "./middleware/not-found.middleware.js";
import { requestId } from "./middleware/request-id.middleware.js";
import { requestLogging } from "./middleware/request-logging.middleware.js";
import { createApiRouter } from "./routes/index.js";

export function createApp({ healthService, logger, auth, wallet }) {
    const app = express();

    app.disable("x-powered-by");
    if (auth?.config.trustLoopbackProxy) {
        app.set(
            "trust proxy",
            (address, hop) => hop === 0 && isLoopback(address),
        );
    }
    app.use(requestId);
    app.use(requestLogging(logger));
    app.use(
        helmet({
            strictTransportSecurity: Boolean(auth?.config.trustLoopbackProxy),
        }),
    );
    app.use(express.json({ limit: "16kb" }));
    app.use(
        "/api",
        createApiRouter(healthService, auth && { ...auth, logger }, wallet),
    );
    app.use(notFound);
    app.use(errorHandler(logger));

    return app;
}
