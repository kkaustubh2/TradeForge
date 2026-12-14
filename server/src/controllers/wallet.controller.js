export function createWalletController(wallet) {
    return {
        async get(req, res) {
            res.json({ wallet: await wallet.get(res.locals.user.id) });
        },
        async history(req, res) {
            res.json(
                await wallet.history(res.locals.user.id, res.locals.input),
            );
        },
    };
}
