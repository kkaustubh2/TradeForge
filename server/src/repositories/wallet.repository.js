export function createWalletRepository(Wallet) {
    return {
        find(userId, session) {
            const query = Wallet.findOne({ userId }).lean();
            return session
                ? query.session(session)
                : query.readConcern("majority");
        },
        async insert(wallet, session) {
            await new Wallet(wallet).save({ session });
        },
        async apply(userId, current, next, session) {
            const { availablePaise, reservedPaise, sequence } = current;
            const result = await Wallet.updateOne(
                { userId, availablePaise, reservedPaise, sequence },
                { $set: next },
                { session, runValidators: true },
            );
            return result.modifiedCount === 1;
        },
    };
}
