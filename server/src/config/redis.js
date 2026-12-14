import Redis from "ioredis";

const incrementWindow = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('PTTL', KEYS[1])}
`;

export function createValkey(url, logger) {
    let connectedAtStartup = false;
    const client = new Redis(url, {
        lazyConnect: true,
        connectTimeout: 3_000,
        commandTimeout: 1_000,
        socketTimeout: 3_000,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        autoResendUnfulfilledCommands: false,
        maxRetriesPerRequest: 0,
        retryStrategy(attempt) {
            if (!connectedAtStartup || attempt > 5) return null;
            return Math.min(100 * 2 ** (attempt - 1), 1_000);
        },
    });

    client.on("error", () => logger.warn("valkey_connection_error"));
    client.on("reconnecting", (delayMs) =>
        logger.debug("valkey_reconnecting", { delayMs }),
    );

    async function checkReady() {
        if (client.status !== "ready" || (await client.ping()) !== "PONG") {
            throw new Error("Valkey is unavailable.");
        }
    }

    return {
        async connect() {
            await client.connect();
            await checkReady();
            connectedAtStartup = true;
            logger.info("valkey_connected");
        },
        async disconnect() {
            client.disconnect();
        },
        async incrementRateLimit(key, windowMs) {
            const [count, ttlMs] = await client.eval(
                incrementWindow,
                1,
                key,
                windowMs,
            );
            return { count, ttlMs };
        },
        checkReady,
    };
}
