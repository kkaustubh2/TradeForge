import { AppError } from "./app-error.js";

export function invalidToken() {
    return new AppError(
        401,
        "INVALID_TOKEN",
        "A valid authentication token is required.",
    );
}
