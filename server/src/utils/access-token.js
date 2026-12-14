import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const issuer = "tradeforge";
const audience = "tradeforge-api";
const algorithm = "HS256";
const tokenType = "at+jwt";
export const accessTokenLifetimeSeconds = 15 * 60;

export function issueAccessToken(key, userId, sessionId) {
    return new SignJWT({ sid: String(sessionId) })
        .setProtectedHeader({ alg: algorithm, typ: tokenType })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(String(userId))
        .setJti(randomUUID())
        .setIssuedAt()
        .setExpirationTime(`${accessTokenLifetimeSeconds}s`)
        .sign(key);
}

export async function verifyAccessToken(key, token) {
    const { payload } = await jwtVerify(token, key, {
        algorithms: [algorithm],
        issuer,
        audience,
        typ: tokenType,
        requiredClaims: ["iat", "exp", "sub", "sid"],
        maxTokenAge: accessTokenLifetimeSeconds,
    });
    if (
        ![payload.sub, payload.sid].every(
            (id) => typeof id === "string" && /^[a-f0-9]{24}$/.test(id),
        )
    ) {
        throw new Error("Invalid access token claims.");
    }
    return { userId: payload.sub, sessionId: payload.sid };
}
