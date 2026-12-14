import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { createDatabase } from "../../src/config/database.js";
import { validateEnv } from "../../src/config/env.js";
import { createLogger } from "../../src/config/logger.js";
import { createValkey } from "../../src/config/redis.js";
import { createHealthService } from "../../src/services/health.service.js";
import { testEnvironment } from "../fixtures/environment.js";

const logger = createLogger("silent");

function buildApp(dependencies, appLogger = logger) {
    return createApp({
        healthService: createHealthService(dependencies),
        logger: appLogger,
    });
}

describe("health with native services", () => {
    let database;
    let valkey;

    beforeAll(async () => {
        const env = validateEnv(testEnvironment());
        database = createDatabase(env.mongoUri, logger);
        valkey = createValkey(env.redisUrl, logger);
        await database.connect();
        await valkey.connect();
    });

    afterAll(async () => {
        await Promise.all([valkey?.disconnect(), database?.disconnect()]);
    });

    it("responds ready after probing the MongoDB writable primary and Valkey", async () => {
        const checkDatabase = vi.fn(database.checkReady);
        const checkValkey = vi.fn(valkey.checkReady);
        const app = buildApp({
            database: { checkReady: checkDatabase },
            valkey: { checkReady: checkValkey },
        });

        await request(app)
            .get("/api/ready")
            .expect("Cache-Control", "no-store")
            .expect(200, { status: "ready" });
        expect(checkDatabase).toHaveBeenCalledTimes(1);
        expect(checkValkey).toHaveBeenCalledTimes(1);
    });
});

describe("HTTP health and error responses", () => {
    it("reports liveness without contacting dependencies", async () => {
        const checkReady = vi.fn();
        const app = buildApp({
            database: { checkReady },
            valkey: { checkReady },
        });

        await request(app)
            .get("/api/health")
            .expect("Cache-Control", "no-store")
            .expect(200, { status: "ok" });
        expect(checkReady).not.toHaveBeenCalled();
    });

    it.each(["database", "valkey"])(
        "reports 503 when %s is unavailable",
        async (dependency) => {
            const available = { checkReady: async () => {} };
            const unavailable = {
                checkReady: async () => {
                    throw new Error("private address or password");
                },
            };
            const app = buildApp({
                database: available,
                valkey: available,
                [dependency]: unavailable,
            });
            const response = await request(app)
                .get("/api/ready")
                .expect("Cache-Control", "no-store")
                .expect(503);

            expect(response.body).toEqual({
                error: {
                    code: "SERVICE_UNAVAILABLE",
                    message: "Service is unavailable.",
                    requestId: response.headers["x-request-id"],
                },
            });
        },
    );

    it("reports 503 during shutdown without probing dependencies", async () => {
        const checkReady = vi.fn();
        const app = buildApp({
            database: { checkReady },
            valkey: { checkReady },
            isShuttingDown: () => true,
        });
        await request(app).get("/api/ready").expect(503);
        expect(checkReady).not.toHaveBeenCalled();
    });

    it("returns a consistent 404 with a server-generated request ID", async () => {
        const response = await request(buildApp({}))
            .get("/missing")
            .set("X-Request-Id", "client-token")
            .expect(404);
        const requestId = response.headers["x-request-id"];

        expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
        expect(response.body).toEqual({
            error: {
                code: "NOT_FOUND",
                message: "Route not found.",
                requestId,
            },
        });
    });

    it("rejects and avoids logging malformed JSON, credentials, and query strings", async () => {
        const logs = [];
        const app = buildApp(
            {},
            createLogger("info", (line) => logs.push(line)),
        );
        const response = await request(app)
            .post("/missing?token=hidden-query")
            .set("Authorization", "Bearer hidden-token")
            .set("Content-Type", "application/json")
            .send('{"private":"hidden-body"')
            .expect(400);

        expect(response.body.error).toMatchObject({
            code: "INVALID_JSON",
            message: "Malformed JSON request body.",
        });
        expect(logs.join("")).not.toMatch(/hidden-/);
        expect(logs.map(JSON.parse)).toContainEqual(
            expect.objectContaining({
                event: "http_request",
                status: 400,
                method: "POST",
                requestId: response.headers["x-request-id"],
            }),
        );
    });

    it("enforces the JSON size limit", async () => {
        const response = await request(buildApp({}))
            .post("/missing")
            .send({ text: "x".repeat(16_384) })
            .expect(413);
        expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
    });

    it("redacts unexpected errors in both the response and logs", async () => {
        const logs = [];
        const app = createApp({
            healthService: {
                isReady: async () => {
                    throw new Error("secret driver exception");
                },
            },
            logger: createLogger("info", (line) => logs.push(JSON.parse(line))),
        });
        const response = await request(app).get("/api/ready").expect(500);
        const requestId = response.headers["x-request-id"];

        expect(response.body).toEqual({
            error: {
                code: "INTERNAL_ERROR",
                message: "Internal server error.",
                requestId,
            },
        });
        expect(logs).toContainEqual(
            expect.objectContaining({
                event: "http_error",
                requestId,
                status: 500,
            }),
        );
        expect(JSON.stringify(logs)).not.toContain("secret driver exception");
    });
});
