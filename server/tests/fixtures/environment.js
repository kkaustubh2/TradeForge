import { randomBytes } from "node:crypto";

export function testEnvironment(overrides = {}) {
    return {
        NODE_ENV: "test",
        HOST: "127.0.0.1",
        PORT: "0",
        MONGODB_URI:
            process.env.TEST_MONGODB_URI ??
            "mongodb://localhost:27017/tradeforge_test?replicaSet=rs0",
        REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6379",
        LOG_LEVEL: "info",
        AUTH_JWT_SECRET: randomBytes(32).toString("base64url"),
        ...overrides,
    };
}
