import mongoose from "mongoose";

const connectionTimeoutMs = 3_000;
const probeTimeoutMs = 1_000;

export function createDatabase(uri, logger) {
    const connection = mongoose.createConnection();

    connection.on("error", () => logger.warn("mongodb_connection_error"));
    connection.on("disconnected", () => logger.debug("mongodb_disconnected"));
    connection.on("reconnected", () => logger.info("mongodb_reconnected"));

    async function checkReady() {
        if (!connection.db)
            throw new Error("MongoDB connection is unavailable.");

        const hello = await connection.db.command(
            { hello: 1 },
            {
                readPreference: "primary",
                signal: AbortSignal.timeout(probeTimeoutMs),
            },
        );
        if (!hello.setName || hello.isWritablePrimary !== true) {
            throw new Error(
                "MongoDB must have a writable replica set primary.",
            );
        }
    }

    return {
        async connect() {
            await connection.openUri(uri, {
                serverSelectionTimeoutMS: connectionTimeoutMs,
                connectTimeoutMS: connectionTimeoutMs,
                bufferCommands: false,
                readPreference: "primary",
                w: "majority",
            });
            await checkReady();
            logger.info("mongodb_connected");
        },
        disconnect: () => connection.destroy(),
        checkReady,
        connection,
    };
}
