import { cashAccounts } from "../constants/transaction.constants.js";
import { AppError } from "../errors/app-error.js";

export const isNonNegativeSafeInteger = (value) =>
    Number.isSafeInteger(value) && value >= 0;
export const isPositiveSafeInteger = (value) =>
    Number.isSafeInteger(value) && value > 0;

export function requirePositivePaise(amount) {
    if (!isPositiveSafeInteger(amount)) {
        throw new AppError(
            400,
            "INVALID_AMOUNT",
            "Amount must be a positive safe integer in paise.",
        );
    }
}

export function walletTotal({ availablePaise, reservedPaise }) {
    if (
        !isNonNegativeSafeInteger(availablePaise) ||
        !isNonNegativeSafeInteger(reservedPaise) ||
        availablePaise > Number.MAX_SAFE_INTEGER - reservedPaise
    ) {
        throw new AppError(
            409,
            "BALANCE_RANGE",
            "Wallet balance is outside the supported range.",
        );
    }
    return availablePaise + reservedPaise;
}

export function applyCashPostings(current, postings) {
    walletTotal(current);
    let available = BigInt(current.availablePaise);
    let reserved = BigInt(current.reservedPaise);
    for (const { account, deltaPaise } of postings) {
        if (account === cashAccounts.AVAILABLE) available += BigInt(deltaPaise);
        if (account === cashAccounts.RESERVED) reserved += BigInt(deltaPaise);
    }
    if (available < 0n || reserved < 0n) {
        throw new AppError(
            409,
            "INSUFFICIENT_FUNDS",
            "The requested cash balance is insufficient.",
        );
    }
    if (available + reserved > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new AppError(
            409,
            "BALANCE_RANGE",
            "Wallet balance is outside the supported range.",
        );
    }
    return {
        availablePaise: Number(available),
        reservedPaise: Number(reserved),
    };
}
