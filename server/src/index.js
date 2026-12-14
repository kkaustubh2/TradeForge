import { once } from "node:events";
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { createDatabase } from "./config/database.js";
import { loadEnv } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { createValkey } from "./config/redis.js";
import { createWalletModule } from "./config/wallet.js";
import { createSessionModel } from "./models/session.model.js";
import { createUserModel } from "./models/user.model.js";
import { createAuthService } from "./services/auth.service.js";
import { createHealthService } from "./services/health.service.js";
import { createSessionService } from "./services/session.service.js";

const startupTimeoutMs = 8_000;
const shutdownTimeoutMs = 5_000;

async function main() {
    let env;
    try {
        env = loadEnv();
    } catch (error) {
        createLogger().error("startup_failed", {
            stage: "configuration",
            message: error.message,
        });
        process.exitCode = 1;
        return;
    }

    const logger = createLogger(env.logLevel);
    const stop = new AbortController();
    const stopping = once(stop.signal, "abort");
    let database;
    let valkey;
    let server;
    let stage = "mongodb";

    async function shutdown(reason, exitCode) {
        if (stop.signal.aborted) return;
        stop.abort();
        clearTimeout(startupTimer);
        process.exitCode = exitCode;
        logger.info("shutdown_started", { reason });

        const deadline = setTimeout(() => {
            server?.closeAllConnections();
            logger.error("shutdown_timed_out", { reason });
            process.exit(1);
        }, shutdownTimeoutMs);

        try {
            if (server) {
                await new Promise((resolve) =>
                    server.close((error) => {
                        if (error && error.code !== "ERR_SERVER_NOT_RUNNING") {
                            logger.error("http_close_failed");
                            process.exitCode = 1;
                        }
                        resolve();
                    }),
                );
            }

            const results = await Promise.allSettled([
                database?.disconnect(),
                valkey?.disconnect(),
            ]);
            if (results.some(({ status }) => status === "rejected")) {
                logger.error("infrastructure_close_failed");
                process.exitCode = 1;
            }
            logger.info("shutdown_complete", {
                reason,
                exitCode: process.exitCode,
            });
        } finally {
            clearTimeout(deadline);
        }
    }

    const startupTimer = setTimeout(() => {
        logger.error("startup_timed_out", { stage });
        void shutdown("startup_timeout", 1);
    }, startupTimeoutMs);
    process.on("SIGINT", () => void shutdown("SIGINT", 0));
    process.on("SIGTERM", () => void shutdown("SIGTERM", 0));

    try {
        database = createDatabase(env.mongoUri, logger);
        await Promise.race([database.connect(), stopping]);
        if (stop.signal.aborted) return;

        stage = "valkey";
        valkey = createValkey(env.redisUrl, logger);
        await Promise.race([valkey.connect(), stopping]);
        if (stop.signal.aborted) return;

        stage = "database_indexes";
        const User = createUserModel(database.connection);
        const Session = createSessionModel(database.connection);
        const wallet = createWalletModule(database.connection, User, logger);
        await Promise.race([
            Promise.all([User.init(), Session.init(), wallet.initialize()]),
            stopping,
        ]);
        if (stop.signal.aborted) return;

        stage = "http";
        const healthService = createHealthService({
            database,
            valkey,
            isShuttingDown: () => stop.signal.aborted,
        });
        const sessions = createSessionService(Session, logger);
        const auth = {
            service: createAuthService({
                User,
                sessions,
                config: env.auth,
                wallet,
            }),
            config: env.auth,
            valkey,
        };
        server = createServer(
            createApp({ healthService, logger, auth, wallet: wallet.service }),
        );
        server.listen(env.port, env.host);
        await once(server, "listening", { signal: stop.signal });
        clearTimeout(startupTimer);
        server.on("error", () => {
            logger.error("http_server_error");
            void shutdown("http_error", 1);
        });
        logger.info("server_listening", {
            host: env.host,
            port: server.address().port,
        });
    } catch {
        if (stop.signal.aborted) return;

        logger.error("startup_failed", { stage });
        await shutdown("startup_failure", 1);
    }
}

await main();
