import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
    cashAccounts,
    initialCapitalPaise,
    transactionTypes,
} from "../../src/constants/transaction.constants.js";
import {
    authPath,
    createAuthFixture,
    login,
    password,
    register,
} from "../fixtures/auth.js";

let fixture;
beforeAll(async () => {
    fixture = await createAuthFixture();
});
afterAll(async () => {
    await fixture?.close();
});

it("provisions a wallet and balanced opening journal through HTTPS-only production registration", async () => {
    const api = fixture.api({
        allowLocalHttp: false,
        trustLoopbackProxy: true,
    });
    const body = { email: "atomic-wallet@example.test", password };
    await api.post(`${authPath}/register`).send(body).expect(403);
    const {
        body: { user },
    } = await api
        .post(`${authPath}/register`)
        .set("X-Forwarded-Proto", "https")
        .send(body)
        .expect(201);
    const balance = {
        availablePaise: initialCapitalPaise,
        reservedPaise: 0,
        sequence: 1,
    };
    expect(
        await fixture.wallet.Wallet.findOne({ userId: user.id }).lean(),
    ).toMatchObject(balance);
    expect(
        await fixture.wallet.Ledger.findOne({ userId: user.id }).lean(),
    ).toMatchObject({
        transactionId: `opening:${user.id}`,
        type: transactionTypes.OPENING,
        sequence: 1,
        postings: [
            {
                account: cashAccounts.ISSUANCE,
                deltaPaise: -initialCapitalPaise,
            },
            {
                account: cashAccounts.AVAILABLE,
                deltaPaise: initialCapitalPaise,
            },
        ],
        balanceAfter: { availablePaise: initialCapitalPaise, reservedPaise: 0 },
    });
    await api
        .post(`${authPath}/register`)
        .set("X-Forwarded-Proto", "https")
        .send(body)
        .expect(409);
    expect(
        await fixture.wallet.Wallet.countDocuments({ userId: user.id }),
    ).toBe(1);
    expect(
        await fixture.wallet.Ledger.countDocuments({ userId: user.id }),
    ).toBe(1);
});

it("rolls back wallet and user creation when the opening journal cannot be recorded", async () => {
    const api = fixture.api();
    const email = "rollback-registration@example.test";
    let staged;
    let stagedUser;
    const spy = vi
        .spyOn(fixture.wallet.ledger, "record")
        .mockImplementationOnce(async (journal, session) => {
            stagedUser = journal.userId;
            staged =
                Boolean(
                    await fixture.User.exists({ _id: stagedUser }).session(
                        session,
                    ),
                ) &&
                Boolean(
                    await fixture.wallet.Wallet.exists({
                        userId: stagedUser,
                    }).session(session),
                );
            throw new Error("Injected journal insert failure");
        });
    try {
        await register(api, email).expect(500);
        expect(staged).toBe(true);
        expect(await fixture.User.exists({ email })).toBeNull();
        expect(
            await fixture.wallet.Wallet.exists({ userId: stagedUser }),
        ).toBeNull();
        expect(
            await fixture.wallet.Ledger.exists({ userId: stagedUser }),
        ).toBeNull();
    } finally {
        spy.mockRestore();
    }
    await register(api, email).expect(201);
});

it("can explicitly provision a legacy user exactly once, including concurrent attempts", async () => {
    const user = await fixture.User.create({
        email: "legacy@example.test",
        passwordHash: "fixture",
    });
    expect(await fixture.wallet.Wallet.exists({ userId: user.id })).toBeNull();
    const allocations = await Promise.all([
        fixture.wallet.provisioning.provision(user.id),
        fixture.wallet.provisioning.provision(user.id),
    ]);
    expect(allocations.map(({ transactionId }) => transactionId)).toEqual(
        Array(2).fill(`opening:${user.id}`),
    );
    expect(
        await fixture.wallet.Wallet.countDocuments({ userId: user.id }),
    ).toBe(1);
    expect(
        await fixture.wallet.Ledger.countDocuments({ userId: user.id }),
    ).toBe(1);

    await expect(
        fixture.wallet.Wallet.create({
            userId: user.id,
            availablePaise: 1,
            reservedPaise: 0,
            sequence: 1,
        }),
    ).rejects.toMatchObject({ code: 11000 });
    const { _id, ...journal } = await fixture.wallet.Ledger.findOne({
        userId: user.id,
    }).lean();
    await expect(
        fixture.wallet.Ledger.create({
            ...journal,
            transactionId: "different-opening-id",
        }),
    ).rejects.toMatchObject({ code: 11000 });
    expect(await fixture.wallet.Ledger.collection.indexes()).toContainEqual(
        expect.objectContaining({
            key: { userId: 1, type: 1 },
            unique: true,
            partialFilterExpression: { type: transactionTypes.OPENING },
        }),
    );
});

it("dry-runs and explicitly applies the operator command only to the selected isolated account", async () => {
    const user = await fixture.User.create({
        email: "migration-cli@example.test",
        passwordHash: "fixture",
    });
    const other = await fixture.User.create({
        email: "migration-other@example.test",
        passwordHash: "fixture",
    });
    const script = fileURLToPath(
        new URL("../../src/scripts/provision-wallet.js", import.meta.url),
    );
    const run = async (...flags) => {
        const { stdout } = await promisify(execFile)(
            process.execPath,
            [
                script,
                "--database",
                fixture.connection.name,
                "--user",
                user.id,
                ...flags,
            ],
            {
                env: {
                    ...process.env,
                    NODE_ENV: "development",
                    MONGODB_URI: fixture.mongoUri,
                },
                timeout: 5_000,
            },
        );
        return JSON.parse(stdout);
    };
    expect(await run()).toMatchObject({
        mode: "dry-run",
        usersWithoutWallets: 1,
    });
    expect(await fixture.wallet.Wallet.exists({ userId: user.id })).toBeNull();
    expect(await run("--apply")).toMatchObject({
        transactionId: `opening:${user.id}`,
        sequence: 1,
    });
    expect(await run("--apply")).toMatchObject({
        transactionId: `opening:${user.id}`,
        sequence: 1,
    });
    expect(
        await fixture.wallet.Ledger.countDocuments({ userId: user.id }),
    ).toBe(1);
    expect(await fixture.wallet.Wallet.exists({ userId: other.id })).toBeNull();
});

it("returns only the authenticated user's wallet and paginates their transaction history", async () => {
    const api = fixture.api();
    const email = "wallet-owner@example.test";
    const {
        body: { user },
    } = await register(api, email).expect(201);
    const {
        body: { user: other },
    } = await register(api, "other-wallet@example.test").expect(201);
    const {
        body: { accessToken },
    } = await login(api, email).expect(200);

    await fixture.wallet.service.reserve({
        userId: user.id,
        amountPaise: 10,
        idempotencyKey: "reserve",
    });
    await fixture.wallet.service.release({
        userId: user.id,
        amountPaise: 3,
        idempotencyKey: "release",
    });
    await fixture.wallet.service.credit({
        userId: other.id,
        amountPaise: 100,
        idempotencyKey: "other-credit",
    });
    await api.get("/api/v1/wallet").expect(401);
    await api.get("/api/v1/wallet/transactions").expect(401);
    await api
        .get("/api/v1/wallet")
        .query({ userId: other.id })
        .auth(accessToken, { type: "bearer" })
        .expect("Cache-Control", "no-store")
        .expect(200, {
            wallet: {
                currency: "INR",
                availablePaise: initialCapitalPaise - 7,
                reservedPaise: 7,
                totalPaise: initialCapitalPaise,
            },
        });
    await api
        .get("/api/v1/wallet/transactions")
        .query({ limit: 101 })
        .auth(accessToken, { type: "bearer" })
        .expect(400);
    await api
        .get("/api/v1/wallet/transactions")
        .query({ userId: other.id })
        .auth(accessToken, { type: "bearer" })
        .expect(400);
    await api
        .post("/api/v1/wallet/credit")
        .auth(accessToken, { type: "bearer" })
        .send({ amountPaise: 1 })
        .expect(404);

    const { body: first } = await api
        .get("/api/v1/wallet/transactions")
        .query({ limit: 2 })
        .auth(accessToken, { type: "bearer" })
        .expect(200);
    expect(first.transactions.map(({ sequence }) => sequence)).toEqual([3, 2]);
    expect(first.nextCursor).toBe("2");
    const { body: second } = await api
        .get("/api/v1/wallet/transactions")
        .query({ limit: 2, before: first.nextCursor })
        .auth(accessToken, { type: "bearer" })
        .expect(200);
    expect(
        second.transactions.map(({ transactionId }) => transactionId),
    ).toEqual([`opening:${user.id}`]);
    expect(second.nextCursor).toBeNull();
});
