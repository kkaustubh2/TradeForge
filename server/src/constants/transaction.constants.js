export const initialCapitalPaise = 100_000_000;

export const transactionTypes = Object.freeze({
    OPENING: "OPENING",
    RESERVE: "RESERVE",
    RELEASE: "RELEASE",
    DEBIT: "DEBIT",
    CREDIT: "CREDIT",
});

export const cashAccounts = Object.freeze({
    AVAILABLE: "WALLET_AVAILABLE",
    RESERVED: "WALLET_RESERVED",
    ISSUANCE: "SYSTEM_ISSUANCE",
    CLEARING: "SYSTEM_CLEARING",
});
