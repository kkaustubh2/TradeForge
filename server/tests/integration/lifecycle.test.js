import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import { testEnvironment } from "../fixtures/environment.js";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const exec = promisify(execFile);
const processes = [];

function startProcess(overrides) {
    const env = testEnvironment(overrides);
    for (const key of Object.keys(env)) {
        if (env[key] === undefined) delete env[key];
    }

    const child = spawn(process.execPath, ["src/index.js"], {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
    });
    const output = createInterface({ input: child.stdout });
    const logs = [];
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
        stderr += chunk;
    });
    const listening = new Promise((resolve) => {
        output.on("line", (line) => {
            const entry = JSON.parse(line);
            logs.push(entry);
            if (entry.event === "server_listening") resolve(entry.port);
        });
    });

    const exited = once(child, "close").then(([code, signal]) => ({
        code,
        signal,
        logs,
        stderr,
    }));
    processes.push({ child, exited });
    return { child, listening, exited };
}

function listeningPort({ listening, exited }) {
    return Promise.race([
        listening,
        exited.then(({ code, logs, stderr }) => {
            throw new Error(
                `Server exited before listening (code ${code}): ${JSON.stringify(logs)} ${stderr}`,
            );
        }),
    ]);
}

afterEach(async () => {
    await Promise.all(
        processes.splice(0).map(({ child, exited }) => {
            if (child.exitCode === null && child.signalCode === null)
                child.kill("SIGKILL");
            return exited;
        }),
    );
});

it("imports and composes the Express app without opening a listener or connection", async () => {
    const source = `
    import net from 'node:net';
    const forbidden = () => { throw new Error('Unexpected network operation'); };
    net.Server.prototype.listen = forbidden;
    net.Socket.prototype.connect = forbidden;
    const { createApp } = await import('./src/app.js');
    createApp({ healthService: {}, logger: {} });
  `;
    await exec(process.execPath, ["--input-type=module", "--eval", source], {
        cwd,
        timeout: 3_000,
    });
});

it.each(["SIGTERM", "SIGINT"])(
    "serves real probes and shuts down cleanly on %s",
    async (signal) => {
        const server = startProcess();
        const port = await listeningPort(server);
        const ready = await fetch(`http://127.0.0.1:${port}/api/ready`, {
            signal: AbortSignal.timeout(2_000),
        });
        expect(ready.status).toBe(200);
        expect(await ready.json()).toEqual({ status: "ready" });

        const profile = await fetch(`http://127.0.0.1:${port}/api/v1/auth/me`, {
            signal: AbortSignal.timeout(2_000),
        });
        expect(profile.status).toBe(401);
        expect((await profile.json()).error.code).toBe("INVALID_TOKEN");

        server.child.kill(signal);
        const result = await server.exited;

        expect(result).toMatchObject({ code: 0, signal: null, stderr: "" });
        expect(
            result.logs.filter(({ event }) => event === "shutdown_started"),
        ).toEqual([expect.objectContaining({ reason: signal })]);
        expect(result.logs).toContainEqual(
            expect.objectContaining({
                event: "shutdown_complete",
                exitCode: 0,
            }),
        );
    },
    10_000,
);

it("forces shutdown at the drain deadline even when a second signal arrives", async () => {
    const server = startProcess();
    const port = await listeningPort(server);
    const socket = createConnection({ host: "127.0.0.1", port });

    try {
        await once(socket, "connect");
        const response = once(socket, "data", {
            signal: AbortSignal.timeout(2_000),
        });
        socket.write(
            "POST /api/health HTTP/1.1\r\nHost: localhost\r\nExpect: 100-continue\r\n" +
                "Content-Type: application/json\r\nContent-Length: 20\r\n\r\n",
        );
        const [chunk] = await response;
        expect(chunk.toString()).toContain("100 Continue");

        server.child.kill("SIGTERM");
        server.child.kill("SIGINT");
        const result = await server.exited;

        expect(result).toMatchObject({ code: 1, signal: null });
        expect(
            result.logs.filter(({ event }) => event === "shutdown_started"),
        ).toHaveLength(1);
        expect(result.logs).toContainEqual(
            expect.objectContaining({ event: "shutdown_timed_out" }),
        );
    } finally {
        socket.destroy();
    }
}, 12_000);

it("fails validation before opening connections and ignores the development .env in test mode", async () => {
    const result = await startProcess({ MONGODB_URI: undefined }).exited;

    expect(result).toMatchObject({ code: 1, signal: null });
    expect(result.logs).toEqual([
        expect.objectContaining({
            event: "startup_failed",
            stage: "configuration",
            message: expect.stringMatching(/MONGODB_URI/),
        }),
    ]);
});

it("exits after a failed Valkey connection and cleans up the already-connected MongoDB client", async () => {
    const unavailable = createServer((socket) => socket.destroy());
    unavailable.listen(0, "127.0.0.1");
    await once(unavailable, "listening");

    try {
        const result = await startProcess({
            REDIS_URL: `redis://127.0.0.1:${unavailable.address().port}`,
        }).exited;
        expect(result).toMatchObject({ code: 1, signal: null });
        expect(result.logs.map(({ event }) => event)).toEqual(
            expect.arrayContaining([
                "mongodb_connected",
                "startup_failed",
                "shutdown_complete",
            ]),
        );
        expect(result.logs).toContainEqual(
            expect.objectContaining({
                event: "startup_failed",
                stage: "valkey",
            }),
        );
        expect(result.logs).not.toContainEqual(
            expect.objectContaining({ event: "server_listening" }),
        );
    } finally {
        await new Promise((resolve) => unavailable.close(resolve));
    }
}, 10_000);
