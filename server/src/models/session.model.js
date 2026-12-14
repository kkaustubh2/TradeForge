import { Schema } from "mongoose";

const sessionSchema = new Schema(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true,
        },
        refreshHash: { type: String, required: true, select: false },
        usedRefreshHashes: { type: [String], default: [], select: false },
        expiresAt: { type: Date, required: true, immutable: true },
        revokedAt: { type: Date, default: null },
    },
    { timestamps: true },
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export function createSessionModel(connection) {
    return connection.model("Session", sessionSchema);
}
