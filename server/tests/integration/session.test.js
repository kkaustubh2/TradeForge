import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { hashRefreshToken } from "../../src/utils/refresh-token.js";
import {
    authPath,
    createAuthFixture,
    login,
    profile,
    refresh,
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
    await register(api, email).expect(201);
    return (await login(api, email).expect(200)).body;
}

function logout(api, token) {
    return api.post(`${authPath}/logout`).auth(token, { type: "bearer" });
}

it("rotates refresh secrets and revokes only the reused session family", async () => {
    const email = "rotation@example.test";
    const initial = await signIn(email);
    const otherFamily = (await login(api, email).expect(200)).body;
    const [sessionId] = initial.refreshToken.split(".");
    const prior = await fixture.Session.findById(sessionId).lean();

    const { body: rotated } = await refresh(api, initial.refreshToken)
        .expect("Cache-Control", "no-store")
        .expect(200);
    expect(rotated.refreshToken.split(".")[0]).toBe(sessionId);
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);
    expect(rotated.accessToken).not.toBe(initial.accessToken);

    const session = await fixture.Session.findById(sessionId)
        .select("+refreshHash +usedRefreshHashes")
        .lean();
    expect(session.refreshHash).toBe(hashRefreshToken(rotated.refreshToken));
    expect(session.usedRefreshHashes).toEqual([
        hashRefreshToken(initial.refreshToken),
    ]);
    expect(session.expiresAt).toEqual(prior.expiresAt);
    expect(
        session.expiresAt.getTime() - session.createdAt.getTime(),
    ).toBeCloseTo(7 * 86_400_000, -3);
    await profile(api, rotated.accessToken).expect(200);

    const replay = await refresh(api, initial.refreshToken).expect(401);
    await refresh(api, rotated.refreshToken).expect(401);
    await profile(api, rotated.accessToken).expect(401);
    await profile(api, otherFamily.accessToken).expect(200);
    expect(
        (await fixture.Session.findById(sessionId).lean()).revokedAt,
    ).toBeInstanceOf(Date);
    expect(fixture.logs).toContainEqual(
        expect.objectContaining({
            event: "refresh_token_reuse",
            requestId: replay.headers["x-request-id"],
        }),
    );
});

it("rejects a guessed secret without revoking the real session", async () => {
    const { accessToken, refreshToken } = await signIn("guessed@example.test");
    const [sessionId] = refreshToken.split(".");
    const guessed = `${sessionId}.${randomBytes(32).toString("base64url")}`;

    await refresh(api, guessed).expect(401);
    await logout(api, guessed).expect(204);
    await refresh(api, accessToken).expect(401);
    await profile(api, accessToken).expect(200);
    await refresh(api, refreshToken).expect(200);
});

it("logs out idempotently and immediately denies both token types", async () => {
    const tokens = await signIn("logout@example.test");
    await logout(api, tokens.refreshToken).expect(204);
    await logout(api, tokens.refreshToken).expect(204);
    await refresh(api, tokens.refreshToken).expect(401);
    await profile(api, tokens.accessToken).expect(401);
});

it("rejects expired families before relying on the MongoDB TTL cleanup", async () => {
    const tokens = await signIn("expiry@example.test");
    const [sessionId] = tokens.refreshToken.split(".");
    const session = await fixture.Session.findById(sessionId);
    await fixture.Session.collection.updateOne(
        { _id: session._id },
        { $set: { expiresAt: new Date(Date.now() - 5_000) } },
    );

    await refresh(api, tokens.refreshToken).expect(401);
    await profile(api, tokens.accessToken).expect(401);
});

it("revokes an exhausted family and retains its bounded rotation history", async () => {
    const tokens = await signIn("rotation-cap@example.test");
    const [sessionId] = tokens.refreshToken.split(".");
    const history = Array.from({ length: 1_024 }, (_, index) =>
        hashRefreshToken(`fixture-${index}`),
    );
    await fixture.Session.updateOne(
        { _id: sessionId },
        { $set: { usedRefreshHashes: history } },
    );

    await refresh(api, tokens.refreshToken).expect(401);
    await profile(api, tokens.accessToken).expect(401);
    const session = await fixture.Session.findById(sessionId)
        .select("+usedRefreshHashes")
        .lean();
    expect(session.usedRefreshHashes).toEqual(history);
    expect(session.revokedAt).toBeInstanceOf(Date);
});
