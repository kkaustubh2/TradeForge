export function createLedgerRepository(Ledger) {
    return {
        find(transactionId, session) {
            const query = Ledger.findOne({ transactionId }).lean();
            return session
                ? query.session(session)
                : query.readConcern("majority");
        },
        async append(journal, session) {
            return (await new Ledger(journal).save({ session })).toObject();
        },
        page(userId, limit, before) {
            const filter =
                before === undefined
                    ? { userId }
                    : { userId, sequence: { $lt: before } };
            return Ledger.find(filter)
                .sort({ sequence: -1 })
                .limit(limit + 1)
                .readConcern("majority")
                .lean();
        },
        scan(userId, session) {
            return Ledger.find({ userId })
                .session(session)
                .sort({ sequence: 1 })
                .lean()
                .cursor();
        },
    };
}
