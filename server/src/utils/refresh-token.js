import { createHash, randomBytes } from "node:crypto";

export function createRefreshToken(sessionId) {
    return `${sessionId}.${randomBytes(32).toString("base64url")}`;
}

export function parseRefreshToken(token) {
    const match = /^([a-f0-9]{24})\.[A-Za-z0-9_-]{43}$/.exec(token);
    if (!match) return null;

    return { sessionId: match[1], hash: hashRefreshToken(token) };
}

export function hashRefreshToken(token) {
    return createHash("sha256").update(token).digest("hex");
}
