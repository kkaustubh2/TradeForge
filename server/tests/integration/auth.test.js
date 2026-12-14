import { randomBytes } from "node:crypto";
import express from "express";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { roles } from "../../src/constants/role.constants.js";
import { authenticate } from "../../src/middleware/auth.middleware.js";
import { errorHandler } from "../../src/middleware/error.middleware.js";
import { requireRole } from "../../src/middleware/role.middleware.js";
import { hashRefreshToken } from "../../src/utils/refresh-token.js";
import {
    authPath,
    createAuthFixture,
    login,
    password,
    profile,
    register,
} from "../fixtures/auth.js";

let fixture;
let api;

beforeAll(async () => {
    fixture = await createAuthFixture();
});
afterAll(async () => {
    await fixture?.close();
});
beforeEach(() => {
    api = fixture.api();
});

async function signIn(email) {
    const {
        body: { user },
    } = await register(api, email).expect(201);
    const { body: tokens } = await login(api, email).expect(200);
    return { user, tokens };
}

it("registers normalized USER accounts and returns only the owner's public profile", async () => {
    const {
        body: { user },
    } = await register(api, "  Trader@Example.test  ").expect(201);
    expect(user).toEqual({
        id: expect.any(String),
        email: "trader@example.test",
        role: roles.USER,
    });
    const { body: tokens } = await login(api, "TRADER@example.test")
        .expect("Cache-Control", "no-store")
        .expect(200);
    expect(tokens).toEqual({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        tokenType: "Bearer",
        expiresIn: 900,
    });
    await profile(api, tokens.accessToken)
        .query({ userId: "64a000000000000000000000" })
        .expect(200, { user });

    const storedUser = await fixture.User.findById(user.id)
        .select("+passwordHash")
        .lean();
    expect(storedUser.passwordHash).toMatch(
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
    );
    expect(storedUser.passwordHash).not.toContain(password);
    const { queryPlanner } = await fixture.User.findOne({
        email: user.email,
    }).explain();
    expect(JSON.stringify(queryPlanner.winningPlan)).toContain("email_1");
    expect(await fixture.Session.collection.indexes()).toContainEqual(
        expect.objectContaining({
            key: { expiresAt: 1 },
            expireAfterSeconds: 0,
        }),
    );
    const [sessionId] = tokens.refreshToken.split(".");
    const session = await fixture.Session.findById(sessionId)
        .select("+refreshHash +usedRefreshHashes")
        .lean();
    expect(session.refreshHash).toBe(hashRefreshToken(tokens.refreshToken));
    expect(session.usedRefreshHashes).toEqual([]);
    expect(JSON.stringify(session)).not.toContain(tokens.refreshToken);
    expect(JSON.stringify(fixture.logs)).not.toContain(tokens.accessToken);
    expect(JSON.stringify(fixture.logs)).not.toContain(tokens.refreshToken);
    expect(JSON.stringify(fixture.logs)).not.toContain(password);
    expect(JSON.stringify(fixture.logs)).not.toContain(storedUser.passwordHash);
});

it("rejects duplicate normalized emails and preserves the original password", async () => {
    await register(api, "duplicate@example.test").expect(201);
    const duplicate = await api
        .post(`${authPath}/register`)
        .send({
            email: " Duplicate@EXAMPLE.test ",
            password: `${password} changed`,
        })
        .expect(409);
    expect(duplicate.body.error.code).toBe("EMAIL_IN_USE");
    expect(
        await fixture.User.countDocuments({ email: "duplicate@example.test" }),
    ).toBe(1);
    await login(api, "duplicate@example.test").expect(200);
});

it("uses the same safe response for invalid credentials and unknown accounts", async () => {
    await register(api, "credentials@example.test").expect(201);
    for (const email of ["credentials@example.test", "missing@example.test"]) {
        const response = await login(api, email, "wrong password").expect(401);
        expect(response.body.error).toEqual({
            code: "INVALID_CREDENTIALS",
            message: "Email or password is incorrect.",
            requestId: expect.any(String),
        });
    }
});

it.each([
    { role: "ADMIN" },
    { status: "DISABLED" },
    { balance: 10_000 },
    { email: { $ne: null } },
    { password: "too short" },
])(
    "rejects registration with disallowed fields or invalid values: %j",
    async (fields) => {
        const email = "privilege@example.test";
        await api
            .post(`${authPath}/register`)
            .send({ email, password, ...fields })
            .expect(400);
        expect(await fixture.User.exists({ email })).toBeNull();
    },
);

it("requires an access token and rejects tampered, expired, and wrong-audience tokens", async () => {
    const { user, tokens } = await signIn("token-check@example.test");
    const sessionId = tokens.refreshToken.split(".")[0];
    const now = Math.floor(Date.now() / 1_000);
    const signed = (audience, expiry) =>
        new SignJWT({ sid: sessionId })
            .setProtectedHeader({ alg: "HS256", typ: "at+jwt" })
            .setIssuer("tradeforge")
            .setSubject(user.id)
            .setAudience(audience)
            .setIssuedAt(now - 60)
            .setExpirationTime(expiry)
            .sign(fixture.config.jwtKey);
    const [header, payload, signature] = tokens.accessToken.split(".");
    const tampered = `${header}.${payload}.${signature[0] === "a" ? "b" : "a"}${signature.slice(1)}`;

    await api
        .get(`${authPath}/me`)
        .expect("WWW-Authenticate", "Bearer")
        .expect(401);
    for (const token of [
        tampered,
        tokens.refreshToken,
        await signed("tradeforge-api", now - 1),
        await signed("wrong-audience", now + 60),
    ]) {
        const response = await profile(api, token).expect(401);
        expect(response.body.error.code).toBe("INVALID_TOKEN");
    }
});

it("uses the current database role and rejects ADMIN access for USER accounts", async () => {
    const { user, tokens } = await signIn("role-check@example.test");
    const app = express();
    app.get(
        "/admin-only",
        authenticate(fixture.service),
        requireRole(roles.ADMIN),
        (req, res) => res.sendStatus(204),
    );
    app.use(errorHandler({ error() {} }));

    await request(app)
        .get("/admin-only")
        .auth(tokens.accessToken, { type: "bearer" })
        .expect(403);
    await fixture.User.updateOne(
        { _id: user.id },
        { $set: { role: roles.ADMIN } },
    );
    await request(app)
        .get("/admin-only")
        .auth(tokens.accessToken, { type: "bearer" })
        .expect(204);
    await profile(api, tokens.accessToken).expect(200, {
        user: { ...user, role: roles.ADMIN },
    });
    await fixture.User.updateOne(
        { _id: user.id },
        { $set: { status: "DISABLED" } },
    );
    await profile(api, tokens.accessToken).expect(401);
    await login(api, user.email).expect(401);
});

it("gates registration and requires HTTPS in production mode", async () => {
    const production = fixture.api({
        registrationEnabled: false,
        allowLocalHttp: false,
        trustLoopbackProxy: true,
    });
    await login(production, "transport@example.test").expect(403);
    const response = await production
        .post(`${authPath}/register`)
        .set("X-Forwarded-Proto", "https")
        .send({ email: "transport@example.test", password })
        .expect(403);
    expect(response.body.error.code).toBe("REGISTRATION_DISABLED");
    expect(
        await fixture.User.exists({ email: "transport@example.test" }),
    ).toBeNull();

    await api
        .post(`${authPath}/login`)
        .set("Host", "external.example.test")
        .send({ email: "transport@example.test", password })
        .expect(403);
});

it("enforces Valkey login limits across normalized addresses and fails closed if the store is unavailable", async () => {
    const email = `limited-${randomBytes(4).toString("hex")}@example.test`;
    for (let attempt = 0; attempt < 10; attempt += 1) {
        await login(api, email, "wrong password").expect(401);
    }
    const blocked = await login(api, ` ${email.toUpperCase()} `).expect(429);
    expect(blocked.headers["retry-after"]).toMatch(/^\d+$/);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");

    const unavailable = fixture.api(
        {},
        {
            incrementRateLimit: async () => {
                throw new Error("private cache address");
            },
        },
    );
    const response = await login(unavailable, email).expect(503);
    expect(response.body.error).toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        message: "Service is unavailable.",
    });
});
