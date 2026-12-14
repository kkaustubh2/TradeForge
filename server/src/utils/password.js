import argon2 from "argon2";

const options = {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
};

// A fixed non-account digest keeps unknown-user verification on the same cost path.
const missingAccountHash =
    "$argon2id$v=19$m=19456,t=2,p=1$feTj11wWm2GGQoVIQFX6ow$GLoQI2BcMG1dXVYd6O9TS2r3aGawFnVxs49dYPUCPBA";

export function hashPassword(password) {
    return argon2.hash(password, options);
}

export function verifyPassword(password, digest = missingAccountHash) {
    return argon2.verify(digest, password);
}
