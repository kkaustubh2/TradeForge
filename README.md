# TradeForge

A real-time stock trading simulator featuring a custom
order-matching engine, portfolio management, financial
ledger and concurrent transaction processing.

## Technology Stack

- React
- Node.js
- Express.js
- MongoDB (Replica Set)
- Valkey (Redis-compatible)
- Socket.IO (planned)

## Backend foundation

Milestone 1 provides an Express server with MongoDB and Valkey connections, health probes, structured logging and graceful shutdown.

Use Node.js 26 and npm 11 with native MongoDB on port 27017 and Valkey on port 6379. The default MongoDB URI expects a writable primary in the `rs0` replica set.

```sh
cd server
npm ci
test -e .env || cp .env.example .env
AUTH_JWT_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')" \
  AUTH_LOCAL_REGISTRATION=true npm run dev
```

Use `npm start` to run without file watching. Set connection URLs and other configuration in `server/.env` or the process environment. The command above generates a temporary signing key and enables registration for this local development run. For a persistent setup, set `AUTH_JWT_SECRET` to a securely generated 32-byte base64url key in the ignored `.env` or secret manager. The default listener is `127.0.0.1:3000`. Express accepts JSON request bodies up to 16 KiB and returns a generated `X-Request-Id` on each response.

| Endpoint | Response |
| --- | --- |
| `GET /api/health` | `200` with `{"status":"ok"}` whenever the process can respond. |
| `GET /api/ready` | `200` with `{"status":"ready"}` when MongoDB reports a writable replica-set primary and Valkey responds to `PING`. Otherwise returns `503` with `error.code` set to `SERVICE_UNAVAILABLE`. |

Logs are JSON lines on stdout. Request logs include the request ID, method, response status and duration. Error responses include a stable code, a public message and the request ID.

Startup waits for both dependency checks and authentication index creation before opening HTTP. Cleanup starts if initialization fails or reaches its eight-second deadline. Readiness probes have one-second deadlines. After a disconnect, Valkey attempts up to five consecutive reconnects. Restart the backend if those attempts are exhausted. `SIGINT` and `SIGTERM` stop HTTP acceptance, drain active requests and close both clients. Shutdown has a five-second deadline and exits nonzero if forced.

## Authentication

| Endpoint | Request and result |
| --- | --- |
| `POST /api/v1/auth/register` | Send JSON `email` and `password` to atomically create a `USER`, its wallet and the opening journal. Returns `201` with the profile. Production requires HTTPS. Local development requires explicit opt-in. |
| `POST /api/v1/auth/login` | Send JSON `email` and `password` to receive an access JWT and a refresh token. |
| `POST /api/v1/auth/refresh` | Send the refresh token in the bearer header to receive replacement credentials. |
| `POST /api/v1/auth/logout` | Send the refresh token in the bearer header to revoke its session. Returns `204`. |
| `GET /api/v1/auth/me` | Send the access JWT in the bearer header to read the signed-in user's profile. |

See the [OpenAPI contract](docs/openapi.auth.yaml), [token and transport policies](docs/SECURITY.md), and [registration transaction diagram](docs/CONCURRENCY.md).

## Wallet

Registration allocates ₹10,00,000 in virtual cash. Use the access JWT as a bearer token for `GET /api/v1/wallet` to read your balances or `GET /api/v1/wallet/transactions` to read your cash journals. Transaction history accepts `limit` and `before`, using `nextCursor` from the preceding page. All amounts are returned in paise. Accounts created before wallet provisioning must be reviewed with the explicit legacy migration procedure.

See the [wallet API contract](docs/openapi.wallet.yaml), [accounting examples and migration](docs/DATABASE.md#explicit-legacy-migration), and [retry and reconciliation context](docs/CONCURRENCY.md).

## Backend tests

From `server/`, run `npm test` while MongoDB and Valkey are running. Foundation tests use `tradeforge_test` by default. Authentication tests create a separate `tradeforge_test_auth_*` database per suite, drop only that generated database, and use isolated Valkey counters with automatic expiry. Controlled failures use injected dependencies or a separate local listener.

Override the test endpoints with `TEST_MONGODB_URI` and `TEST_REDIS_URL`. The MongoDB URI must explicitly select `tradeforge_test` or a database named `tradeforge_test_*`. Include an explicit `authSource` when the test server uses MongoDB authentication. Test startup generates its own signing key and skips the development `.env`.

The Milestone 1 verification passed 28 tests across three suites against the native local services. `npm run dev` started on `127.0.0.1:3000`, and both health endpoints returned `200`. The local checks cover controlled outages and shutdown. Replica-set failover and TLS deployments still need verification.

The Milestone 2 verification passed 53 tests across six suites against the native MongoDB replica set and Valkey. It includes the foundation regressions and verifies the MongoDB email lookup plan and session expiry index.

The Milestone 3 verification passed 78 tests across nine suites on the same native infrastructure. The suite includes the earlier regressions, atomic signup and rollback, duplicate and concurrent cash operations, simulated commit acknowledgement loss, wallet reconciliation, and opt-in migration against an isolated database.
