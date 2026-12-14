import { randomBytes } from "node:crypto";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { createDatabase } from "../../src/config/database.js";
import { validateEnv } from "../../src/config/env.js";
import { createLogger } from "../../src/config/logger.js";
import { createValkey } from "../../src/config/redis.js";
import { createWalletModule } from "../../src/config/wallet.js";
import { createSessionModel } from "../../src/models/session.model.js";
import { createUserModel } from "../../src/models/user.model.js";
import { createAuthService } from "../../src/services/auth.service.js";
import { createSessionService } from "../../src/services/session.service.js";
import { testEnvironment } from "./environment.js";

export const password = "an integration fixture password";
export const authPath = "/api/v1/auth";

export async function createAuthFixture() {
    const base = testEnvironment();
    validateEnv(base);
    const name = `tradeforge_test_auth_${randomBytes(8).toString("hex")}`;
    const env = validateEnv({
        ...base,
        MONGODB_URI: base.MONGODB_URI.replace(
            /^(mongodb(?:\+srv)?:\/\/[^/]+\/)[^?]+/,
            `$1${name}`,
        ),
    });

    const logs = [];
    const logger = createLogger("info", (line) => logs.push(JSON.parse(line)));
    const database = createDatabase(env.mongoUri, logger);
    const valkey = createValkey(env.redisUrl, logger);
    const close = () =>
        Promise.all([database.disconnect(), valkey.disconnect()]);

    try {
        await database.connect();
        if (database.connection.name !== name)
            throw new Error(
                "Refusing to use a non-isolated auth test database.",
            );
        await valkey.connect();
        const User = createUserModel(database.connection);
        const Session = createSessionModel(database.connection);
        const wallet = createWalletModule(database.connection, User, logger);
        await Promise.all([User.init(), Session.init(), wallet.initialize()]);
        const sessions = createSessionService(Session, logger);
        const healthService = { isReady: async () => true };
        const service = createAuthService({
            User,
            sessions,
            config: env.auth,
            wallet,
        });

        return {
            User,
            Session,
            connection: database.connection,
            mongoUri: env.mongoUri,
            wallet,
            service,
            logs,
            config: env.auth,
            api(configOverrides = {}, rateStore = valkey) {
                const config = {
                    ...env.auth,
                    rateLimitPrefix: `${env.auth.rateLimitPrefix}:${randomBytes(8).toString("hex")}`,
                    ...configOverrides,
                };
                return request(
                    createApp({
                        logger,
                        healthService,
                        wallet: wallet.service,
                        auth: {
                            config,
                            service: createAuthService({
                                User,
                                sessions,
                                config,
                                wallet,
                            }),
                            valkey: rateStore,
                        },
                    }),
                );
            },
            async close() {
                try {
                    if (
                        database.connection.name !== name ||
                        !/^tradeforge_test_auth_[a-f0-9]{16}$/.test(name)
                    ) {
                        throw new Error(
                            "Refusing to drop a non-isolated auth test database.",
                        );
                    }
                    await database.connection.dropDatabase();
                } finally {
                    await close();
                }
            },
        };
    } catch (error) {
        await close();
        throw error;
    }
}

export function register(api, email) {
    return api.post(`${authPath}/register`).send({ email, password });
}

export function login(api, email, suppliedPassword = password) {
    return api
        .post(`${authPath}/login`)
        .send({ email, password: suppliedPassword });
}

export function refresh(api, token) {
    return api.post(`${authPath}/refresh`).auth(token, { type: "bearer" });
}

export function profile(api, token) {
    return api.get(`${authPath}/me`).auth(token, { type: "bearer" });
}
