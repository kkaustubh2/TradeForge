export function isLoopback(address) {
    return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address);
}

export function readAuthConfig(environment, { nodeEnv, host, databaseName }) {
    const {
        AUTH_JWT_SECRET: secret,
        AUTH_TRUST_LOOPBACK_PROXY: trustProxy = "false",
        AUTH_LOCAL_REGISTRATION: localRegistration = "false",
    } = environment;

    if (!/^[A-Za-z0-9_-]{43}$/.test(secret ?? "")) {
        throw new Error(
            "AUTH_JWT_SECRET must be 32 random bytes encoded as base64url.",
        );
    }
    const jwtKey = Buffer.from(secret, "base64url");
    if (jwtKey.toString("base64url") !== secret) {
        throw new Error(
            "AUTH_JWT_SECRET must be 32 random bytes encoded as base64url.",
        );
    }
    if (
        !["true", "false"].includes(trustProxy) ||
        (trustProxy === "true" &&
            (nodeEnv !== "production" || !isLoopback(host)))
    ) {
        throw new Error(
            "AUTH_TRUST_LOOPBACK_PROXY requires production mode and a loopback HOST when enabled.",
        );
    }
    if (
        !["true", "false"].includes(localRegistration) ||
        (localRegistration === "true" &&
            (nodeEnv !== "development" || !isLoopback(host)))
    ) {
        throw new Error(
            "AUTH_LOCAL_REGISTRATION requires development mode and a loopback HOST when enabled.",
        );
    }

    return Object.freeze({
        jwtKey,
        trustLoopbackProxy: trustProxy === "true",
        allowLocalHttp: nodeEnv !== "production",
        registrationEnabled:
            nodeEnv !== "development" || localRegistration === "true",
        rateLimitPrefix: `tradeforge:${nodeEnv === "test" ? databaseName : nodeEnv}:auth`,
    });
}
