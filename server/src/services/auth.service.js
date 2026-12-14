import { Types } from "mongoose";
import { roles } from "../constants/role.constants.js";
import { AppError } from "../errors/app-error.js";
import { invalidToken } from "../errors/auth.errors.js";
import { userStatuses } from "../models/user.model.js";
import {
    accessTokenLifetimeSeconds,
    issueAccessToken,
    verifyAccessToken,
} from "../utils/access-token.js";
import { hashPassword, verifyPassword } from "../utils/password.js";

function profile(user) {
    return { id: String(user._id), email: user.email, role: user.role };
}

export function createAuthService({ User, sessions, config, wallet }) {
    async function activeUser(userId) {
        const user = await User.findOne({
            _id: userId,
            status: userStatuses.ACTIVE,
        }).lean();
        if (!user) throw invalidToken();
        return user;
    }

    async function tokens(user, { sessionId, refreshToken }) {
        return {
            accessToken: await issueAccessToken(
                config.jwtKey,
                user._id,
                sessionId,
            ),
            refreshToken,
            tokenType: "Bearer",
            expiresIn: accessTokenLifetimeSeconds,
        };
    }

    return {
        async register({ email, password }) {
            if (!config.registrationEnabled) {
                throw new AppError(
                    403,
                    "REGISTRATION_DISABLED",
                    "Registration is currently unavailable.",
                );
            }

            const passwordHash = await hashPassword(password);
            const userId = new Types.ObjectId();
            try {
                return await wallet.transact(
                    async (session) => {
                        const user = await new User({
                            _id: userId,
                            email,
                            passwordHash,
                            role: roles.USER,
                        }).save({ session });
                        await wallet.provisioning.provision(userId, session);
                        return profile(user);
                    },
                    {
                        recover: () =>
                            wallet.transact(async (session) => {
                                const opening =
                                    await wallet.provisioning.openingReceipt(
                                        String(userId),
                                        session,
                                    );
                                if (!opening) return undefined;
                                const user = await User.findById(userId)
                                    .session(session)
                                    .lean();
                                return user ? profile(user) : undefined;
                            }),
                    },
                );
            } catch (error) {
                if (error.code !== 11000 || error.keyPattern?.email !== 1)
                    throw error;
                throw new AppError(
                    409,
                    "EMAIL_IN_USE",
                    "An account already uses this email address.",
                );
            }
        },
        async login({ email, password }) {
            const user = await User.findOne({ email })
                .select("+passwordHash")
                .lean();
            const validPassword = await verifyPassword(
                password,
                user?.passwordHash,
            );
            if (!validPassword || user?.status !== userStatuses.ACTIVE) {
                throw new AppError(
                    401,
                    "INVALID_CREDENTIALS",
                    "Email or password is incorrect.",
                );
            }

            return tokens(user, await sessions.start(user._id));
        },
        async refresh(token, requestId) {
            const session = await sessions.rotate(token, requestId);
            return tokens(await activeUser(session.userId), session);
        },
        logout: (token) => sessions.revoke(token),
        async authenticate(token) {
            let identity;
            try {
                identity = await verifyAccessToken(config.jwtKey, token);
            } catch {
                throw invalidToken();
            }

            if (!(await sessions.isActive(identity.sessionId, identity.userId)))
                throw invalidToken();
            return profile(await activeUser(identity.userId));
        },
    };
}
