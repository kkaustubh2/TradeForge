import { describe, expect, it } from "vitest";
import { validateEnv } from "../../src/config/env.js";
import { testEnvironment } from "../fixtures/environment.js";

describe("environment validation", () => {
    it("defaults to loopback and permits explicit isolated test configuration", () => {
        const config = validateEnv(testEnvironment({ HOST: undefined }));
        expect(config).toMatchObject({
            host: "127.0.0.1",
            port: 0,
            nodeEnv: "test",
        });
    });

    it.each([
        ["NODE_ENV", "staging"],
        ["PORT", "1.5"],
        ["PORT", "65536"],
        ["HOST", "https://secret@host"],
        ["LOG_LEVEL", "verbose"],
        ["MONGODB_URI", undefined],
        ["MONGODB_URI", "mongodb:secret@host"],
        ["MONGODB_URI", "mongodb://localhost:27017/tradeforge"],
        ["REDIS_URL", ""],
        ["REDIS_URL", "https://user:secret@localhost"],
        ["REDIS_URL", "redis://user:secret@localhost/incorrect-db"],
        ["AUTH_JWT_SECRET", undefined],
        ["AUTH_JWT_SECRET", "secret@too-short"],
        ["AUTH_LOCAL_REGISTRATION", "true"],
        ["AUTH_TRUST_LOOPBACK_PROXY", "true"],
    ])("rejects invalid %s without leaking its value", (name, value) => {
        expect(() => validateEnv(testEnvironment({ [name]: value }))).toThrow(
            new RegExp(name),
        );
        expect(() =>
            validateEnv(testEnvironment({ [name]: value })),
        ).not.toThrow(/secret@/);
    });

    it("rejects a dynamic port in development", () => {
        expect(() =>
            validateEnv(testEnvironment({ NODE_ENV: "development" })),
        ).toThrow(/PORT/);
    });

    it("requires a loopback bind for explicitly trusted production proxies", () => {
        expect(() =>
            validateEnv(
                testEnvironment({
                    NODE_ENV: "production",
                    HOST: "0.0.0.0",
                    PORT: "3000",
                    AUTH_TRUST_LOOPBACK_PROXY: "true",
                }),
            ),
        ).toThrow(/AUTH_TRUST_LOOPBACK_PROXY/);
    });

    it("enables atomic production registration and keeps production transport restricted", () => {
        expect(
            validateEnv(
                testEnvironment({ NODE_ENV: "production", PORT: "3000" }),
            ).auth,
        ).toMatchObject({ registrationEnabled: true, allowLocalHttp: false });
        expect(() =>
            validateEnv(
                testEnvironment({
                    NODE_ENV: "production",
                    PORT: "3000",
                    AUTH_LOCAL_REGISTRATION: "true",
                }),
            ),
        ).toThrow(/AUTH_LOCAL_REGISTRATION/);
    });
});
