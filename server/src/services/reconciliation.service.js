import { transactionTypes } from "../constants/transaction.constants.js";
import { applyCashPostings, walletTotal } from "../utils/money.js";
import { walletOwnerId } from "../utils/wallet-identity.js";
import { isValidCashJournal } from "../validators/ledger.validator.js";

function equalBalances(left, right) {
    return (
        left.availablePaise === right.availablePaise &&
        left.reservedPaise === right.reservedPaise
    );
}

export function createReconciliationService({ wallets, ledger, transact }) {
    return {
        reconcile(owner, session) {
            const userId = walletOwnerId(owner);
            return transact(
                async (activeSession) => {
                    const actual = await wallets.find(userId, activeSession);
                    let expected = { availablePaise: 0, reservedPaise: 0 };
                    let reviewed = 0;
                    let issue = null;

                    for await (const journal of ledger.scan(
                        userId,
                        activeSession,
                    )) {
                        if (
                            journal.sequence !== reviewed + 1 ||
                            !isValidCashJournal(journal) ||
                            (reviewed === 0 &&
                                (journal.type !== transactionTypes.OPENING ||
                                    journal.transactionId !==
                                        `opening:${userId}`))
                        ) {
                            issue = "INVALID_JOURNAL";
                            break;
                        }
                        try {
                            expected = applyCashPostings(
                                expected,
                                journal.postings,
                            );
                        } catch {
                            issue = "INVALID_RUNNING_BALANCE";
                            break;
                        }
                        if (!equalBalances(expected, journal.balanceAfter)) {
                            issue = "JOURNAL_BALANCE_MISMATCH";
                            break;
                        }
                        reviewed += 1;
                    }

                    if (!issue) {
                        if (!actual) issue = "WALLET_MISSING";
                        else if (!reviewed) issue = "OPENING_JOURNAL_MISSING";
                        else if (
                            actual.sequence !== reviewed ||
                            !equalBalances(actual, expected)
                        )
                            issue = "WALLET_BALANCE_MISMATCH";
                    }
                    return {
                        userId,
                        matches: issue === null,
                        issue,
                        reviewed,
                        expected: {
                            ...expected,
                            totalPaise: walletTotal(expected),
                        },
                        actual: actual && {
                            availablePaise: actual.availablePaise,
                            reservedPaise: actual.reservedPaise,
                            sequence: actual.sequence,
                        },
                    };
                },
                { session },
            );
        },
    };
}
