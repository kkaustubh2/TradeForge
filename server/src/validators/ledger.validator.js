import {
    cashAccounts,
    initialCapitalPaise,
    transactionTypes,
} from "../constants/transaction.constants.js";
import {
    isNonNegativeSafeInteger,
    isPositiveSafeInteger,
} from "../utils/money.js";

function hasTransfer(postings, from, to, amount) {
    return (
        postings?.length === 2 &&
        postings[0]?.account === from &&
        postings[0].deltaPaise === -amount &&
        postings[1]?.account === to &&
        postings[1].deltaPaise === amount
    );
}

export function isValidCashJournal({
    type,
    amountPaise,
    postings,
    balanceAfter,
    sequence,
}) {
    if (
        !isPositiveSafeInteger(amountPaise) ||
        !isPositiveSafeInteger(sequence) ||
        !isNonNegativeSafeInteger(balanceAfter?.availablePaise) ||
        !isNonNegativeSafeInteger(balanceAfter?.reservedPaise) ||
        balanceAfter.availablePaise >
            Number.MAX_SAFE_INTEGER - balanceAfter.reservedPaise
    )
        return false;

    const { AVAILABLE, RESERVED, ISSUANCE, CLEARING } = cashAccounts;
    switch (type) {
        case transactionTypes.OPENING:
            return (
                sequence === 1 &&
                amountPaise === initialCapitalPaise &&
                balanceAfter.availablePaise === amountPaise &&
                balanceAfter.reservedPaise === 0 &&
                hasTransfer(postings, ISSUANCE, AVAILABLE, amountPaise)
            );
        case transactionTypes.RESERVE:
            return (
                sequence > 1 &&
                hasTransfer(postings, AVAILABLE, RESERVED, amountPaise)
            );
        case transactionTypes.RELEASE:
            return (
                sequence > 1 &&
                hasTransfer(postings, RESERVED, AVAILABLE, amountPaise)
            );
        case transactionTypes.DEBIT:
            return (
                sequence > 1 &&
                (hasTransfer(postings, AVAILABLE, CLEARING, amountPaise) ||
                    hasTransfer(postings, RESERVED, CLEARING, amountPaise))
            );
        case transactionTypes.CREDIT:
            return (
                sequence > 1 &&
                hasTransfer(postings, CLEARING, AVAILABLE, amountPaise)
            );
        default:
            return false;
    }
}
