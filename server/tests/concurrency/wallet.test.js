import mongoose from "mongoose";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { initialCapitalPaise } from "../../src/constants/transaction.constants.js";
import { createAuthFixture, register } from "../fixtures/auth.js";

let fixture;
beforeAll(async () => {
    fixture = await createAuthFixture();
});
afterAll(async () => {
    await fixture?.close();
});

async function owner(name) {
    const {
        body: { user },
    } = await register(fixture.api(), `${name}@example.test`).expect(201);
    return user.id;
}

function driverError(label) {
    return Object.assign(new Error("Injected driver error label"), {
        hasErrorLabel: (value) => value === label,
    });
}

it.each(["reserve", "debit"])(
    "permits only one concurrent %s against the same limited wallet",
    async (operation) => {
        const userId = await owner(`race-${operation}`);
        const { service, Ledger, reconciliation } = fixture.wallet;
        const amountPaise = 70_000_000;
        const outcomes = await Promise.allSettled(
            ["first", "second"].map((idempotencyKey) =>
                service[operation]({ userId, amountPaise, idempotencyKey }),
            ),
        );
        expect(
            outcomes.filter(({ status }) => status === "fulfilled"),
        ).toHaveLength(1);
        expect(
            outcomes.find(({ status }) => status === "rejected").reason,
        ).toMatchObject({ code: "INSUFFICIENT_FUNDS" });
        const reserve = operation === "reserve";
        expect(await service.get(userId)).toMatchObject({
            availablePaise: initialCapitalPaise - amountPaise,
            reservedPaise: reserve ? amountPaise : 0,
            totalPaise: reserve
                ? initialCapitalPaise
                : initialCapitalPaise - amountPaise,
        });
        expect(await Ledger.countDocuments({ userId })).toBe(2);
        expect(await reconciliation.reconcile(userId)).toMatchObject({
            matches: true,
        });
    },
);

it("returns one durable receipt for concurrent duplicate financial requests", async () => {
    const userId = await owner("concurrent-replay");
    const { service, Ledger } = fixture.wallet;
    const operation = {
        userId,
        amountPaise: 100,
        idempotencyKey: "same-request",
    };
    const results = await Promise.all(
        Array.from({ length: 4 }, () => service.debit(operation)),
    );
    expect(
        results.every(
            ({ transactionId, sequence }) =>
                transactionId === results[0].transactionId && sequence === 2,
        ),
    ).toBe(true);
    expect(await Ledger.countDocuments({ userId })).toBe(2);
    expect(await service.get(userId)).toMatchObject({
        totalPaise: initialCapitalPaise - 100,
    });
});

it("retries a transient transaction after rolling back its staged writes", async () => {
    const userId = await owner("transient-retry");
    const { service, transact, Ledger } = fixture.wallet;
    let attempts = 0;
    await transact(async (session) => {
        attempts += 1;
        await service.reserve(
            { userId, amountPaise: 10, idempotencyKey: "retry" },
            session,
        );
        if (attempts === 1) throw driverError("TransientTransactionError");
    });
    expect(attempts).toBe(2);
    expect(await Ledger.countDocuments({ userId })).toBe(2);
    expect(await service.get(userId)).toMatchObject({ reservedPaise: 10 });
});

it("stops retrying after the bounded transient budget", async () => {
    const work = vi.fn(async () => {
        throw driverError("TransientTransactionError");
    });
    await expect(fixture.wallet.transact(work)).rejects.toMatchObject({
        code: "TRANSACTION_RETRY_LIMIT",
    });
    expect(work).toHaveBeenCalledTimes(5);
});

it.each(["labelled", "network"])(
    "confirms a real committed journal after simulated %s commit acknowledgements are lost",
    async (failure) => {
        const userId = await owner(`unknown-commit-${failure}`);
        const { connection, wallet } = fixture;
        const start = connection.startSession.bind(connection);
        let commitAttempts = 0;
        const sessionSpy = vi
            .spyOn(connection, "startSession")
            .mockImplementationOnce(async () => {
                const session = await start();
                const nativeCommit = session.commitTransaction.bind(session);
                session.commitTransaction = async () => {
                    commitAttempts += 1;
                    if (commitAttempts === 1) await nativeCommit();
                    throw failure === "labelled"
                        ? driverError("UnknownTransactionCommitResult")
                        : new mongoose.mongo.MongoNetworkError(
                              "Injected commit response loss",
                          );
                };
                return session;
            });
        const journalSpy = vi.spyOn(wallet.ledger, "record");
        try {
            const operation = {
                userId,
                amountPaise: 30,
                idempotencyKey: "lost-ack",
            };
            const result = await wallet.service.debit(operation);
            expect(commitAttempts).toBe(5);
            expect(journalSpy).toHaveBeenCalledTimes(1);
            expect(result.type).toBe("DEBIT");
            expect(await wallet.service.debit(operation)).toMatchObject({
                transactionId: result.transactionId,
            });
            expect(await wallet.Ledger.countDocuments({ userId })).toBe(2);
            expect(await wallet.service.get(userId)).toMatchObject({
                totalPaise: initialCapitalPaise - 30,
            });
        } finally {
            sessionSpy.mockRestore();
            journalSpy.mockRestore();
        }
    },
);
