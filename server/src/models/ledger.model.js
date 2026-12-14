import { Schema } from "mongoose";
import {
    cashAccounts,
    transactionTypes,
} from "../constants/transaction.constants.js";
import { isValidCashJournal } from "../validators/ledger.validator.js";

const postingSchema = new Schema(
    {
        account: {
            type: String,
            required: true,
            enum: Object.values(cashAccounts),
        },
        deltaPaise: { type: Number, required: true },
    },
    { _id: false },
);

const balanceSchema = new Schema(
    {
        availablePaise: { type: Number, required: true },
        reservedPaise: { type: Number, required: true },
    },
    { _id: false },
);

const ledgerSchema = new Schema(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        transactionId: { type: String, required: true, maxlength: 128 },
        type: {
            type: String,
            required: true,
            enum: Object.values(transactionTypes),
        },
        amountPaise: { type: Number, required: true },
        sequence: { type: Number, required: true },
        postings: { type: [postingSchema], required: true },
        balanceAfter: { type: balanceSchema, required: true },
        createdAt: { type: Date, required: true, default: Date.now },
    },
    { collection: "ledger", versionKey: false },
);

ledgerSchema.index({ transactionId: 1 }, { unique: true });
ledgerSchema.index({ userId: 1, sequence: -1 }, { unique: true });
ledgerSchema.index(
    { userId: 1, type: 1 },
    {
        unique: true,
        partialFilterExpression: { type: transactionTypes.OPENING },
    },
);
ledgerSchema.pre("validate", function () {
    if (!isValidCashJournal(this))
        this.invalidate("postings", "Invalid cash journal.");
});

function rejectMutation() {
    throw new Error("Ledger journals are append-only.");
}

ledgerSchema.pre("save", function () {
    if (!this.isNew) rejectMutation();
});
ledgerSchema.pre(
    [
        "updateOne",
        "updateMany",
        "findOneAndUpdate",
        "replaceOne",
        "findOneAndReplace",
        "deleteOne",
        "deleteMany",
        "findOneAndDelete",
    ],
    { query: true, document: false },
    rejectMutation,
);
ledgerSchema.pre(
    ["updateOne", "deleteOne"],
    { document: true, query: false },
    rejectMutation,
);
ledgerSchema.pre("bulkWrite", rejectMutation);

export function createLedgerModel(connection) {
    return connection.model("Ledger", ledgerSchema);
}
