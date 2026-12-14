export function createHealthService({
    database,
    valkey,
    isShuttingDown = () => false,
}) {
    return {
        async isReady() {
            if (isShuttingDown()) return false;

            const results = await Promise.allSettled([
                database.checkReady(),
                valkey.checkReady(),
            ]);
            return (
                !isShuttingDown() &&
                results.every(({ status }) => status === "fulfilled")
            );
        },
    };
}
