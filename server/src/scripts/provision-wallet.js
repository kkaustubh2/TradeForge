import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { createDatabase } from "../config/database.js";
import { createLogger } from "../config/logger.js";
import { createWalletModule } from "../config/wallet.js";
import { createUserModel } from "../models/user.model.js";
import { walletOwnerId } from "../utils/wallet-identity.js";

async function main() {
    const { values } = parseArgs({
        options: {
            database: { type: "string" },
            user: { type: "string" },
            apply: { type: "boolean" },
        },
    });
    dotenv.config({
        path: fileURLToPath(new URL("../../.env", import.meta.url)),
        quiet: true,
    });
    if (
        process.env.NODE_ENV !== "development" ||
        !values.database ||
        (values.apply && !values.user)
    ) {
        throw new Error(
            "Choose a local development database with --database and an exact --user for --apply.",
        );
    }

    const userId = values.user && walletOwnerId(values.user);
    const uri = process.env.MONGODB_URI;
    const { dbName, hosts, srvHost } = new mongoose.mongo.MongoClient(uri)
        .options;
    if (
        dbName !== values.database ||
        srvHost ||
        !hosts.length ||
        hosts.some(
            ({ host }) => !["localhost", "127.0.0.1", "::1"].includes(host),
        )
    )
        throw new Error(
            "The configured MongoDB URI must match the chosen local database.",
        );

    const logger = createLogger("silent");
    const database = createDatabase(uri, logger);
    try {
        await database.connect();
        if (!values.apply) {
            const users = database.connection.db.collection("users");
            const owner = userId
                ? { _id: new mongoose.Types.ObjectId(userId) }
                : {};
            const rows = await users
                .aggregate(
                    [
                        { $match: owner },
                        {
                            $lookup: {
                                from: "wallets",
                                localField: "_id",
                                foreignField: "userId",
                                as: "wallet",
                            },
                        },
                        { $match: { "wallet.0": { $exists: false } } },
                        { $count: "count" },
                    ],
                    { readConcern: { level: "majority" } },
                )
                .toArray();
            console.log(
                JSON.stringify({
                    database: dbName,
                    mode: "dry-run",
                    usersWithoutWallets: rows[0]?.count ?? 0,
                }),
            );
            return;
        }

        const User = createUserModel(database.connection);
        const wallet = createWalletModule(database.connection, User, logger);
        await Promise.all([User.init(), wallet.initialize()]);
        const receipt = await wallet.provisioning.provision(userId);
        console.log(
            JSON.stringify({
                database: dbName,
                transactionId: receipt.transactionId,
                sequence: receipt.sequence,
            }),
        );
    } finally {
        await database.disconnect();
    }
}

try {
    await main();
} catch (error) {
    console.error(
        JSON.stringify({
            error:
                typeof error.code === "string"
                    ? error.code
                    : "MIGRATION_COMMAND_FAILED",
        }),
    );
    process.exitCode = 1;
}
