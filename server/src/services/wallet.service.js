import {
    cashAccounts,
    transactionTypes,
} from "../constants/transaction.constants.js";
import { AppError } from "../errors/app-error.js";
import {
    applyCashPostings,
    isPositiveSafeInteger,
    requirePositivePaise,
    walletTotal,
} from "../utils/money.js";
import { walletOwnerId } from "../utils/wallet-identity.js";
import { isValidCashJournal } from "../validators/ledger.validator.js";

const { AVAILABLE, RESERVED, CLEARING } = cashAccounts;

export function createWalletService({ wallets, ledger, transact }) {
    async function getWallet(userId, session) {
        const wallet = await wallets.find(userId, session);
        if (!wallet)
            throw new AppError(
                404,
                "WALLET_NOT_FOUND",
                "The account does not have a wallet.",
            );
        return wallet;
    }

    function transfer(
        { userId: owner, amountPaise, idempotencyKey },
        type,
        from,
        to,
        session,
    ) {
        const userId = walletOwnerId(owner);
        requirePositivePaise(amountPaise);
        if (
            typeof idempotencyKey !== "string" ||
            !/^[a-zA-Z0-9._:-]{1,96}$/.test(idempotencyKey)
        ) {
            throw new AppError(
                400,
                "INVALID_OPERATION_KEY",
                "A valid operation key is required.",
            );
        }
        const transactionId = `cash:${userId}:${idempotencyKey}`;
        const postings = [
            { account: from, deltaPaise: -amountPaise },
            { account: to, deltaPaise: amountPaise },
        ];

        async function receipt(activeSession) {
            const prior = await ledger.find(transactionId, activeSession);
            if (!prior) return undefined;
            if (!isValidCashJournal(prior)) {
                throw new AppError(
                    409,
                    "WALLET_INTEGRITY",
                    "The recorded cash journal must be reviewed.",
                );
            }
            if (
                String(prior.userId) !== userId ||
                prior.type !== type ||
                prior.amountPaise !== amountPaise ||
                prior.postings?.[0]?.account !== from ||
                prior.postings?.[1]?.account !== to
            ) {
                throw new AppError(
                    409,
                    "OPERATION_KEY_CONFLICT",
                    "The operation key already identifies different cash instructions.",
                );
            }
            return prior;
        }

        return transact(
            async (activeSession) => {
                const prior = await receipt(activeSession);
                if (prior) return prior;

                const current = await getWallet(userId, activeSession);
                if (
                    !isPositiveSafeInteger(current.sequence) ||
                    current.sequence === Number.MAX_SAFE_INTEGER
                ) {
                    throw new AppError(
                        409,
                        "BALANCE_RANGE",
                        "Wallet sequence is outside the supported range.",
                    );
                }
                const balanceAfter = applyCashPostings(current, postings);
                const sequence = current.sequence + 1;
                if (
                    !(await wallets.apply(
                        userId,
                        current,
                        { ...balanceAfter, sequence },
                        activeSession,
                    ))
                ) {
                    throw new AppError(
                        409,
                        "WALLET_INTEGRITY",
                        "The wallet could not be updated safely.",
                    );
                }
                return ledger.record(
                    {
                        userId,
                        transactionId,
                        type,
                        amountPaise,
                        sequence,
                        postings,
                        balanceAfter,
                    },
                    activeSession,
                );
            },
            {
                session,
                recover: () => receipt(),
                retryDuplicate: (error) =>
                    error.keyPattern?.transactionId === 1 ||
                    error.keyPattern?.sequence === 1,
            },
        );
    }

    return {
        reserve: (input, session) =>
            transfer(
                input,
                transactionTypes.RESERVE,
                AVAILABLE,
                RESERVED,
                session,
            ),
        release: (input, session) =>
            transfer(
                input,
                transactionTypes.RELEASE,
                RESERVED,
                AVAILABLE,
                session,
            ),
        credit: (input, session) =>
            transfer(
                input,
                transactionTypes.CREDIT,
                CLEARING,
                AVAILABLE,
                session,
            ),
        debit(input, session) {
            const { account = AVAILABLE } = input;
            if (account !== AVAILABLE && account !== RESERVED) {
                throw new AppError(
                    400,
                    "INVALID_CASH_ACCOUNT",
                    "Debit requires an available or reserved wallet account.",
                );
            }
            return transfer(
                input,
                transactionTypes.DEBIT,
                account,
                CLEARING,
                session,
            );
        },
        async get(owner) {
            const wallet = await getWallet(walletOwnerId(owner));
            return {
                currency: "INR",
                availablePaise: wallet.availablePaise,
                reservedPaise: wallet.reservedPaise,
                totalPaise: walletTotal(wallet),
            };
        },
        async history(owner, page) {
            const userId = walletOwnerId(owner);
            await getWallet(userId);
            return ledger.history(userId, page);
        },
    };
}
