import { afterAll, beforeAll, expect, it } from "vitest";
import { hashRefreshToken } from "../../src/utils/refresh-token.js";
import {
    createAuthFixture,
    login,
    profile,
    refresh,
    register,
} from "../fixtures/auth.js";

let fixture;

beforeAll(async () => {
    fixture = await createAuthFixture();
});
afterAll(async () => {
    await fixture?.close();
});

it("creates exactly one user when normalized registrations race", async () => {
    const first = fixture.api();
    const second = fixture.api();
    const responses = await Promise.all([
        register(first, "race@example.test"),
        register(second, " Race@EXAMPLE.test "),
        register(first, "RACE@example.test"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([
        201, 409, 409,
    ]);
    expect(
        await fixture.User.countDocuments({ email: "race@example.test" }),
    ).toBe(1);
});

it("rotates once across app instances and revokes the family on concurrent reuse", async () => {
    const first = fixture.api();
    const second = fixture.api();
    const email = "refresh-race@example.test";
    await register(first, email).expect(201);
    const { body: original } = await login(first, email).expect(200);
    const responses = await Promise.all([
        refresh(first, original.refreshToken),
        refresh(second, original.refreshToken),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 401]);
    const winning = responses.find(({ status }) => status === 200).body;
    const [sessionId] = original.refreshToken.split(".");
    const session = await fixture.Session.findById(sessionId)
        .select("+refreshHash +usedRefreshHashes")
        .lean();
    expect(session.usedRefreshHashes).toEqual([
        hashRefreshToken(original.refreshToken),
    ]);
    expect(session.refreshHash).toBe(hashRefreshToken(winning.refreshToken));
    expect(session.revokedAt).toBeInstanceOf(Date);
    await profile(first, winning.accessToken).expect(401);
    await refresh(second, winning.refreshToken).expect(401);
});
