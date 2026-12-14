import { AppError } from "../errors/app-error.js";

export function walletOwnerId(value) {
    const id = typeof value === "string" ? value : value?.toHexString?.();
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) {
        throw new AppError(
            400,
            "INVALID_USER_ID",
            "A valid wallet owner is required.",
        );
    }
    return id.toLowerCase();
}
