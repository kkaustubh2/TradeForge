import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
    cashAccounts,
    initialCapitalPaise,
} from "../../src/constants/transaction.constants.js";
import { createAuthFixture, register } from "../fixtures/auth.js";

let fixture;
beforeAll(async () => {
    fixture = await createAuthFixture();
});
afterAll(async () => {
    await fixture?.close();
});

async function newOwner(name) {
    const {
        body: { user },
    } = await register(fixture.api(), `${name}@example.test`).expect(201);
    return user.id;
}

it.each([
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
    "2",
])(
    "rejects invalid paise amount %s without adding a journal",
    async (amountPaise) => {
        const userId = await newOwner(
            `invalid-${String(amountPaise).replace(/[^a-z0-9]/gi, "x")}-${typeof amountPaise}`,
        );
        expect(() =>
            fixture.wallet.service.reserve({
                userId,
                amountPaise,
                idempotencyKey: "invalid",
            }),
        ).toThrow(expect.objectContaining({ code: "INVALID_AMOUNT" }));
        expect(await fixture.wallet.Ledger.countDocuments({ userId })).toBe(1);
    },
);

it("reserves, releases, debits and credits balanced amounts", async () => {
    const userId = await newOwner("cash-movements");
    const { service, Ledger, reconciliation } = fixture.wallet;
    const apply = (idempotencyKey, amountPaise) => ({
        userId,
        amountPaise,
        idempotencyKey,
    });
    await service.reserve(apply("reserve", 70));
    expect(await service.get(userId)).toMatchObject({
        availablePaise: initialCapitalPaise - 70,
        reservedPaise: 70,
        totalPaise: initialCapitalPaise,
    });
    await service.release(apply("release", 10));
    await service.debit({
        ...apply("capture", 30),
        account: cashAccounts.RESERVED,
    });
    await service.credit(apply("credit", 20));

    expect(await service.get(userId)).toMatchObject({
        availablePaise: initialCapitalPaise - 40,
        reservedPaise: 30,
        totalPaise: initialCapitalPaise - 10,
    });
    const journals = await Ledger.find({ userId }).lean();
    expect(journals).toHaveLength(5);
    for (const { postings } of journals)
        expect(
            postings.reduce((total, posting) => total + posting.deltaPaise, 0),
        ).toBe(0);
    expect(await reconciliation.reconcile(userId)).toMatchObject({
        matches: true,
        reviewed: 5,
        issue: null,
    });
});

it("rejects overspending, over-release, and total overflow with no extra journal", async () => {
    const userId = await newOwner("balance-range");
    const { service, Ledger } = fixture.wallet;
    const apply = (idempotencyKey, amountPaise) => ({
        userId,
        amountPaise,
        idempotencyKey,
    });
    for (const [operation, amount] of [
        ["reserve", initialCapitalPaise + 1],
        ["debit", initialCapitalPaise + 1],
        ["release", 1],
    ]) {
        await expect(
            service[operation](apply(operation, amount)),
        ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    }
    await service.reserve(apply("reserve-ok", 1));
    await service.credit(
        apply("max-allowed", Number.MAX_SAFE_INTEGER - initialCapitalPaise),
    );
    await expect(service.credit(apply("overflow", 1))).rejects.toMatchObject({
        code: "BALANCE_RANGE",
    });
    expect(await service.get(userId)).toMatchObject({
        totalPaise: Number.MAX_SAFE_INTEGER,
        reservedPaise: 1,
    });
    expect(await Ledger.countDocuments({ userId })).toBe(3);
});

it("returns the original receipt for replays and refuses changed instructions", async () => {
    const userId = await newOwner("operation-replay");
    const { service, Ledger } = fixture.wallet;
    const operation = { userId, idempotencyKey: "operation", amountPaise: 15 };
    const receipt = await service.debit(operation);
    await service.credit({ ...operation, idempotencyKey: "next" });
    expect(await service.debit(operation)).toMatchObject({
        transactionId: receipt.transactionId,
        balanceAfter: receipt.balanceAfter,
    });
    await expect(
        service.debit({ ...operation, account: cashAccounts.RESERVED }),
    ).rejects.toMatchObject({ code: "OPERATION_KEY_CONFLICT" });
    await expect(
        service.debit({ ...operation, amountPaise: 16 }),
    ).rejects.toMatchObject({ code: "OPERATION_KEY_CONFLICT" });
    expect(await Ledger.countDocuments({ userId })).toBe(3);
});

it("composes cash operations in a transaction and rolls back the full sequence on failure", async () => {
    const userId = await newOwner("cash-rollback");
    const { service, transact, Ledger } = fixture.wallet;
    await expect(
        transact(async (session) => {
            await service.reserve(
                { userId, idempotencyKey: "reserve", amountPaise: 10 },
                session,
            );
            expect(
                await Ledger.countDocuments({ userId }).session(session),
            ).toBe(2);
            await service.debit(
                {
                    userId,
                    idempotencyKey: "debit",
                    amountPaise: initialCapitalPaise,
                },
                session,
            );
        }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(await Ledger.countDocuments({ userId })).toBe(1);
    expect(await service.get(userId)).toMatchObject({
        availablePaise: initialCapitalPaise,
        reservedPaise: 0,
    });
});

it("aborts a composed transaction even if its caller catches a journal failure", async () => {
    const userId = await newOwner("composed-failure");
    const { service, ledger, transact, Ledger } = fixture.wallet;
    const failingWrite = vi
        .spyOn(ledger, "record")
        .mockRejectedValueOnce(new Error("Injected ledger validation failure"));
    try {
        await expect(
            transact(async (session) => {
                await expect(
                    service.reserve(
                        { userId, idempotencyKey: "reserve", amountPaise: 10 },
                        session,
                    ),
                ).rejects.toThrow(/Injected/);
                expect(session.inTransaction()).toBe(false);
            }),
        ).rejects.toThrow(/abort/i);
    } finally {
        failingWrite.mockRestore();
    }
    expect(await Ledger.countDocuments({ userId })).toBe(1);
    expect(await service.get(userId)).toMatchObject({
        availablePaise: initialCapitalPaise,
        reservedPaise: 0,
    });
});

it("rejects unbalanced journals and app-level journal mutations and detects wallet drift", async () => {
    const userId = await newOwner("wallet-drift");
    const { transact, ledger, Ledger, Wallet, reconciliation } = fixture.wallet;
    const journal = await Ledger.findOne({ userId });
    const candidate = journal.toObject();
    candidate.postings[0].deltaPaise = -1;
    await expect(
        transact((session) => ledger.record(candidate, session)),
    ).rejects.toMatchObject({ code: "INVALID_JOURNAL" });
    await expect(
        Ledger.updateOne({ userId }, { $set: { amountPaise: 1 } }),
    ).rejects.toThrow(/append-only/);
    await expect(journal.deleteOne()).rejects.toThrow(/append-only/);
    await expect(
        Ledger.bulkWrite([{ deleteOne: { filter: { userId } } }]),
    ).rejects.toThrow(/append-only/);
    journal.amountPaise = 1;
    await expect(journal.save()).rejects.toThrow();
    await Wallet.collection.updateOne(
        { userId: journal.userId },
        { $inc: { availablePaise: 1 } },
    );
    expect(await reconciliation.reconcile(userId)).toMatchObject({
        matches: false,
        issue: "WALLET_BALANCE_MISMATCH",
        reviewed: 1,
    });
});
