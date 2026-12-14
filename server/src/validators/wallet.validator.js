import { AppError } from "../errors/app-error.js";
import { isPositiveSafeInteger } from "../utils/money.js";

export function validateWalletHistory(query) {
    const input = { limit: 25 };
    for (const [key, raw] of Object.entries(query)) {
        const value =
            typeof raw === "string" && /^[1-9][0-9]{0,15}$/.test(raw)
                ? Number(raw)
                : NaN;
        if (
            !["limit", "before"].includes(key) ||
            !isPositiveSafeInteger(value) ||
            (key === "limit" && value > 100)
        ) {
            throw new AppError(
                400,
                "INVALID_PAGINATION",
                "Use a limit of 1–100 and a positive wallet history cursor.",
            );
        }
        input[key] = value;
    }
    return input;
}
