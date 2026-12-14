import { AppError } from "../errors/app-error.js";

const emailPattern =
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function credentials(body) {
    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 2 ||
        !Object.hasOwn(body, "email") ||
        !Object.hasOwn(body, "password") ||
        typeof body.email !== "string" ||
        typeof body.password !== "string"
    ) {
        throw new AppError(
            400,
            "INVALID_INPUT",
            "Provide only email and password strings.",
        );
    }

    const email = body.email.trim().toLowerCase();
    const password = body.password;
    if (
        email.length > 254 ||
        email.indexOf("@") > 64 ||
        !emailPattern.test(email)
    ) {
        throw new AppError(
            400,
            "INVALID_INPUT",
            "Provide a valid email address.",
        );
    }
    if (
        !password ||
        !password.isWellFormed() ||
        Buffer.byteLength(password) > 512
    ) {
        throw new AppError(
            400,
            "INVALID_INPUT",
            "Provide a password between 1 and 512 UTF-8 bytes.",
        );
    }
    return { email, password };
}

export function validateRegistration(body) {
    const input = credentials(body);
    const characters = Array.from(input.password).length;
    if (characters < 15 || characters > 128) {
        throw new AppError(
            400,
            "INVALID_INPUT",
            "Use a password between 15 and 128 characters.",
        );
    }
    return input;
}

export const validateLogin = credentials;
