import {
    cashAccounts,
    initialCapitalPaise,
    transactionTypes,
} from "../constants/transaction.constants.js";
import { AppError } from "../errors/app-error.js";
import { isValidCashJournal } from "../validators/ledger.validator.js";
import { walletOwnerId } from "../utils/wallet-identity.js";

export const openingTransactionId = (userId) => `opening:${userId}`;

export function createWalletProvisioning({ User, wallets, ledger, transact }) {
    async function openingReceipt(userId, session) {
        const existing = await ledger.find(
            openingTransactionId(userId),
            session,
        );
        const wallet = await wallets.find(userId, session);
        if (!existing && !wallet) return undefined;
        if (
            !existing ||
            !wallet ||
            String(existing.userId) !== userId ||
            existing.type !== transactionTypes.OPENING ||
            !isValidCashJournal(existing)
        ) {
            throw new AppError(
                409,
                "WALLET_INTEGRITY",
                "The wallet and opening journal must be reviewed.",
            );
        }
        return existing;
    }

    return {
        openingReceipt,
        provision(owner, session) {
            const userId = walletOwnerId(owner);
            return transact(
                async (activeSession) => {
                    if (
                        !(await User.exists({ _id: userId }).session(
                            activeSession,
                        ))
                    ) {
                        throw new AppError(
                            404,
                            "USER_NOT_FOUND",
                            "The wallet owner does not exist.",
                        );
                    }
                    const prior = await openingReceipt(userId, activeSession);
                    if (prior) return prior;

                    const balanceAfter = {
                        availablePaise: initialCapitalPaise,
                        reservedPaise: 0,
                    };
                    const sequence = 1;
                    await wallets.insert(
                        { userId, sequence, ...balanceAfter },
                        activeSession,
                    );
                    return ledger.record(
                        {
                            userId,
                            transactionId: openingTransactionId(userId),
                            type: transactionTypes.OPENING,
                            amountPaise: initialCapitalPaise,
                            sequence,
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
                            balanceAfter,
                        },
                        activeSession,
                    );
                },
                {
                    session,
                    recover: () =>
                        transact((session) => openingReceipt(userId, session)),
                    retryDuplicate: (error) =>
                        error.keyPattern?.userId === 1 ||
                        error.keyPattern?.transactionId === 1,
                },
            );
        },
    };
}
