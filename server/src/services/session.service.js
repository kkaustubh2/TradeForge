import { invalidToken } from "../errors/auth.errors.js";
import {
    createRefreshToken,
    hashRefreshToken,
    parseRefreshToken,
} from "../utils/refresh-token.js";

const familyLifetimeMs = 7 * 24 * 60 * 60 * 1_000;
const maxRotations = 1_024;
const lastAllowedRotation = `usedRefreshHashes.${maxRotations - 1}`;

function activeSession(id, now) {
    return { _id: id, revokedAt: null, expiresAt: { $gt: now } };
}

export function createSessionService(Session, logger) {
    return {
        async start(userId) {
            const session = new Session({
                userId,
                expiresAt: new Date(Date.now() + familyLifetimeMs),
            });
            const refreshToken = createRefreshToken(session.id);
            session.refreshHash = hashRefreshToken(refreshToken);
            await session.save();
            return { sessionId: session.id, refreshToken };
        },
        async rotate(token, requestId) {
            const credential = parseRefreshToken(token);
            if (!credential) throw invalidToken();

            const { sessionId, hash } = credential;
            const now = new Date();
            const active = activeSession(sessionId, now);
            const refreshToken = createRefreshToken(sessionId);
            const rotated = await Session.findOneAndUpdate(
                {
                    ...active,
                    refreshHash: hash,
                    [lastAllowedRotation]: { $exists: false },
                },
                {
                    $set: { refreshHash: hashRefreshToken(refreshToken) },
                    $push: { usedRefreshHashes: hash },
                },
                { returnDocument: "after", projection: { userId: 1 } },
            ).lean();

            if (rotated)
                return { sessionId, userId: rotated.userId, refreshToken };

            const reused = await Session.updateOne(
                { ...active, usedRefreshHashes: hash },
                { $set: { revokedAt: now } },
            );
            if (reused.modifiedCount) {
                logger.warn("refresh_token_reuse", { requestId });
            } else {
                await Session.updateOne(
                    {
                        ...active,
                        refreshHash: hash,
                        [lastAllowedRotation]: { $exists: true },
                    },
                    { $set: { revokedAt: now } },
                );
            }
            throw invalidToken();
        },
        async revoke(token) {
            const credential = parseRefreshToken(token);
            if (!credential) throw invalidToken();

            const { sessionId, hash } = credential;
            const now = new Date();
            await Session.updateOne(
                {
                    ...activeSession(sessionId, now),
                    $or: [{ refreshHash: hash }, { usedRefreshHashes: hash }],
                },
                { $set: { revokedAt: now } },
            );
        },
        async isActive(sessionId, userId) {
            return Boolean(
                await Session.exists({
                    ...activeSession(sessionId, new Date()),
                    userId,
                }),
            );
        },
    };
}
