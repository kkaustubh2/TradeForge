import { setTimeout as delay } from "node:timers/promises";
import mongoose from "mongoose";
import { AppError } from "../errors/app-error.js";

const attempts = 5;
const options = {
    readConcern: { level: "snapshot" },
    readPreference: "primary",
    writeConcern: { w: "majority", wtimeoutMS: 2_000 },
    maxCommitTimeMS: 2_000,
};

const hasLabel = (error, label) => error?.hasErrorLabel?.(label) === true;
const pause = (attempt) => delay(5 * 2 ** attempt);
const {
    MongoNetworkError,
    MongoOperationTimeoutError,
    MongoServerSelectionError,
    MongoWriteConcernError,
} = mongoose.mongo;

function isUncertainCommit(error) {
    return (
        hasLabel(error, "UnknownTransactionCommitResult") ||
        hasLabel(error, "RetryableWriteError") ||
        error instanceof MongoNetworkError ||
        error instanceof MongoOperationTimeoutError ||
        error instanceof MongoServerSelectionError ||
        error instanceof MongoWriteConcernError ||
        error?.code === 50
    );
}

async function commit(session) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
            await session.commitTransaction();
            return;
        } catch (error) {
            if (!isUncertainCommit(error)) {
                if (attempt === 0) throw error;
                break;
            }
            if (attempt + 1 < attempts) await pause(attempt);
        }
    }
    throw new AppError(
        503,
        "TRANSACTION_OUTCOME_UNKNOWN",
        "The transaction outcome could not be confirmed.",
    );
}

async function confirmedResult(recover) {
    try {
        return await recover?.();
    } catch (error) {
        if (error instanceof AppError) throw error;
        return undefined;
    }
}

export function createTransactionRunner(connection, logger) {
    return async function transact(
        work,
        { session, recover, retryDuplicate } = {},
    ) {
        if (session) {
            if (
                !session.inTransaction() ||
                session.client !== connection.getClient()
            ) {
                throw new Error(
                    "An active transaction from this connection is required.",
                );
            }
            try {
                return await work(session);
            } catch (error) {
                if (session.inTransaction()) await session.abortTransaction();
                throw error;
            }
        }

        const owned = await connection.startSession();
        try {
            for (let attempt = 0; attempt < attempts; attempt += 1) {
                owned.startTransaction(options);
                try {
                    const result = await work(owned);
                    await commit(owned);
                    return result;
                } catch (error) {
                    if (error.code === "TRANSACTION_OUTCOME_UNKNOWN") {
                        logger.warn("transaction_outcome_unknown");
                        const confirmed = await confirmedResult(recover);
                        if (confirmed !== undefined) return confirmed;
                        throw error;
                    }
                    if (owned.inTransaction()) await owned.abortTransaction();

                    const duplicate =
                        error.code === 11000 && retryDuplicate?.(error);
                    if (duplicate) {
                        const confirmed = await confirmedResult(recover);
                        if (confirmed !== undefined) return confirmed;
                    } else if (!hasLabel(error, "TransientTransactionError")) {
                        throw error;
                    }
                    if (attempt + 1 < attempts) await pause(attempt);
                }
            }
            throw new AppError(
                503,
                "TRANSACTION_RETRY_LIMIT",
                "The transaction could not complete within its retry limit.",
            );
        } finally {
            await owned.endSession();
        }
    };
}
