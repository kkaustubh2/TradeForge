import { Schema } from "mongoose";
import { isNonNegativeSafeInteger } from "../utils/money.js";

const nonNegative = {
    type: Number,
    required: true,
    validate: isNonNegativeSafeInteger,
};
const walletSchema = new Schema(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true,
        },
        availablePaise: nonNegative,
        reservedPaise: nonNegative,
        sequence: nonNegative,
    },
    { timestamps: true },
);

walletSchema.index({ userId: 1 }, { unique: true });
walletSchema.pre("validate", function () {
    if (this.availablePaise > Number.MAX_SAFE_INTEGER - this.reservedPaise) {
        this.invalidate(
            "availablePaise",
            "Wallet total is outside the safe integer range.",
        );
    }
});

export function createWalletModel(connection) {
    return connection.model("Wallet", walletSchema);
}
