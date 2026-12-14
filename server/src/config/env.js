import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { readAuthConfig } from "./auth.js";
import { logLevels } from "./logger.js";

const envFile = fileURLToPath(new URL("../../.env", import.meta.url));

function mongodbDatabaseName(uri) {
    try {
        return new mongoose.mongo.MongoClient(uri).options.dbName;
    } catch {
        throw new Error("MONGODB_URI must be a valid MongoDB connection URI.");
    }
}

function validateRedisUrl(value) {
    try {
        const url = new URL(value);
        const validScheme = /^(redis|rediss):\/\//.test(value);
        const validDatabase =
            /^(?:\/\d*)?$/.test(url.pathname) &&
            Number.isSafeInteger(Number(url.pathname.slice(1)));
        if (
            !validScheme ||
            /\s/.test(value) ||
            !url.hostname ||
            url.port === "0" ||
            !validDatabase ||
            url.hash ||
            url.search
        ) {
            throw new Error();
        }
        decodeURIComponent(url.username);
        decodeURIComponent(url.password);
    } catch {
        throw new Error(
            "REDIS_URL must be a valid redis:// or rediss:// connection URL.",
        );
    }
}

export function validateEnv(environment) {
    const {
        NODE_ENV: nodeEnv = "development",
        HOST: host = "127.0.0.1",
        PORT: rawPort = "3000",
        MONGODB_URI: mongoUri,
        REDIS_URL: redisUrl,
        LOG_LEVEL: logLevel = "info",
    } = environment;

    if (!["development", "test", "production"].includes(nodeEnv)) {
        throw new Error("NODE_ENV must be development, test, or production.");
    }
    const port = Number(rawPort);
    if (
        !/^\d+$/.test(rawPort) ||
        port < (nodeEnv === "test" ? 0 : 1) ||
        port > 65535
    ) {
        throw new Error(
            "PORT must be an integer from 1 to 65535 (0 is allowed in tests).",
        );
    }
    if (!isIP(host) && !/^[a-z0-9][a-z0-9.-]*$/i.test(host)) {
        throw new Error("HOST must be a hostname or IP address.");
    }
    if (!logLevels.includes(logLevel)) {
        throw new Error(`LOG_LEVEL must be one of ${logLevels.join(", ")}.`);
    }

    const databaseName = mongodbDatabaseName(mongoUri);
    if (
        nodeEnv === "test" &&
        !/^tradeforge_test(?:_[a-zA-Z0-9_-]+)?$/.test(databaseName)
    ) {
        throw new Error(
            "Test MONGODB_URI must select tradeforge_test or a tradeforge_test_* database.",
        );
    }
    validateRedisUrl(redisUrl);

    const auth = readAuthConfig(environment, { nodeEnv, host, databaseName });
    return Object.freeze({
        nodeEnv,
        host,
        port,
        mongoUri,
        redisUrl,
        logLevel,
        auth,
    });
}

export function loadEnv() {
    if (process.env.NODE_ENV !== "test") {
        const { error } = dotenv.config({ path: envFile, quiet: true });
        if (error && error.code !== "ENOENT") {
            throw new Error("Could not read server/.env.");
        }
    }
    return validateEnv(process.env);
}
