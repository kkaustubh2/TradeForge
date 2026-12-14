const levels = { debug: 10, info: 20, warn: 30, error: 40, silent: Infinity };

export const logLevels = Object.keys(levels);

export function createLogger(
    level = "info",
    write = (line) => process.stdout.write(line),
) {
    function log(logLevel, event, fields) {
        if (levels[logLevel] >= levels[level]) {
            write(
                `${JSON.stringify({ ...fields, time: new Date().toISOString(), level: logLevel, event })}\n`,
            );
        }
    }

    return {
        debug: (event, fields) => log("debug", event, fields),
        info: (event, fields) => log("info", event, fields),
        warn: (event, fields) => log("warn", event, fields),
        error: (event, fields) => log("error", event, fields),
    };
}
