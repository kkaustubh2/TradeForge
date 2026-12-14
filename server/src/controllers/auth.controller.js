export function createAuthController(authService) {
    return {
        async register(req, res) {
            const user = await authService.register(res.locals.input);
            res.status(201).json({ user });
        },
        async login(req, res) {
            res.json(await authService.login(res.locals.input));
        },
        async refresh(req, res) {
            res.json(await authService.refresh(res.locals.token, req.id));
        },
        async logout(req, res) {
            await authService.logout(res.locals.token);
            res.status(204).end();
        },
        profile(req, res) {
            res.json({ user: res.locals.user });
        },
    };
}
