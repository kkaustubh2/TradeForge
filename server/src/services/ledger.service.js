import { AppError } from "../errors/app-error.js";
import { isValidCashJournal } from "../validators/ledger.validator.js";

export function createLedgerService(repository) {
    return {
        find: repository.find,
        async record(journal, session) {
            if (!session?.inTransaction())
                throw new Error(
                    "Recording a cash journal requires an active transaction.",
                );
            if (!isValidCashJournal(journal)) {
                throw new AppError(
                    400,
                    "INVALID_JOURNAL",
                    "The cash journal is unbalanced or invalid.",
                );
            }
            return repository.append(journal, session);
        },
        async history(userId, { limit, before }) {
            const rows = await repository.page(userId, limit, before);
            const transactions = rows.slice(0, limit).map((row) => ({
                transactionId: row.transactionId,
                type: row.type,
                amountPaise: row.amountPaise,
                sequence: row.sequence,
                postings: row.postings,
                balanceAfter: row.balanceAfter,
                createdAt: row.createdAt,
            }));
            return {
                transactions,
                nextCursor:
                    rows.length > limit
                        ? String(transactions.at(-1).sequence)
                        : null,
            };
        },
        scan: repository.scan,
    };
}
