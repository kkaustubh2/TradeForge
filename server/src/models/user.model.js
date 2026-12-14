import { Schema } from "mongoose";
import { roles } from "../constants/role.constants.js";

export const userStatuses = Object.freeze({
    ACTIVE: "ACTIVE",
    DISABLED: "DISABLED",
});

const userSchema = new Schema(
    {
        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 254,
        },
        passwordHash: { type: String, required: true, select: false },
        role: {
            type: String,
            required: true,
            enum: Object.values(roles),
            default: roles.USER,
        },
        status: {
            type: String,
            required: true,
            enum: Object.values(userStatuses),
            default: userStatuses.ACTIVE,
        },
    },
    { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true });

export function createUserModel(connection) {
    return connection.model("User", userSchema);
}
