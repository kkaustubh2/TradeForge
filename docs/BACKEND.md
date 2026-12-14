# TradeForge — Backend Specification

Version: 1.0 | Status: Milestones 1–3 implemented through wallet and cash ledger. Holdings and later trading features are planned.

Read the root `AGENTS.md` first. This document defines the full project, not authorization to implement every milestone at once. Do not assume any prior draft PRD or architecture documents exist.

## 1. Product and scope

TradeForge is a simulated Indian stock exchange, not a real brokerage. Its key feature is a custom matching engine that matches users' orders with other users or designated simulated liquidity accounts. The project demonstrates financial correctness, concurrency, data structures, real-time communication, reliability and testability.

- ₹10,00,000 initial virtual cash per user (100,000,000 paise).
- Initially 20 fictional/simulated listings referencing Indian stock symbols; prices and trading data are simulated, not current exchange quotes.
- Continuous trading, integer share quantities, market and limit orders, partial fills, cancellations, portfolio and trade history.
- Seed designated simulated market accounts with explicitly recorded virtual funds and stock allocations to provide initial liquidity. No arbitrary price randomization may override the last executed price. An opening reference price is separate from the last traded price.
- No real money, payments, exchange integration, leverage, short selling, derivatives, brokerage, taxes or regulatory-compliance claims in the MVP.

Stack: React frontend (later), Node.js/Express/Mongoose/dotenv, MongoDB replica set, Valkey via a compatible Redis client, Socket.IO, BullMQ when justified, Vitest/Supertest, k6, GitHub Actions. Native local services; no Docker requirement. Keep the backend a modular monolith initially.

## 2. Current environment and milestone 1

The foundation uses Express 5.3.0, Mongoose 9.13.4, dotenv 18.0.10 and ioredis. See the [README](../README.md) for local setup, probe responses and integration test commands.

Local development defaults for `server/.env.example` (no credentials):

```dotenv
PORT=3000
HOST=127.0.0.1
NODE_ENV=development
MONGODB_URI=mongodb://localhost:27017/tradeforge?replicaSet=rs0
REDIS_URL=redis://127.0.0.1:6379
LOG_LEVEL=info
```

If an existing `.env` exists, inspect safely and preserve user configuration; never expose secrets. Create a local `.env` from the safe example only if absent. For tests use explicit test environment variables and an isolated database. Validate configuration before opening connections. Do not silently fall back to production or development databases during tests.

### Milestone 1 — backend foundation (the only authorized implementation initially)

Implement, using the structure in AGENTS.md:

- `src/config/env.js`: validated environment, supported NODE_ENV, integer port and nonempty valid MongoDB and Redis URLs; redact sensitive config in errors. Support isolated test overrides. No auth secrets required until auth is implemented.
- `src/config/database.js`: explicit connect/disconnect, bounded connection timeouts; verify local replica set supports writes. Use actual ping/readiness checks with timeouts rather than trusting a cached flag alone.
- `src/config/redis.js`: use a compatible Redis client (e.g. `redis` or `ioredis`; choose and justify one), connect/disconnect, error event handling and bounded reconnect/startup behavior. Verify Valkey PING. Do not introduce BullMQ yet.
- `src/config/logger.js`: structured logs (e.g. Pino or a small structured JSON logger), levels, request IDs; never log credentials, authorization headers or raw request bodies by default.
- `src/app.js`: Express app factory or exported application without import-time network connections; JSON size limit, request ID, structured request logging, route composition, consistent 404 and centralized errors. Do not add authentication or trading routes.
- `src/index.js`: initialize infrastructure then listen; bind `127.0.0.1` by default; fail startup cleanly if required dependencies cannot connect; handle SIGINT/SIGTERM once, stop HTTP acceptance, close infrastructure, enforce a bounded shutdown timeout, and return appropriate exit status. Clean up partially started resources after startup failure.
- `GET /api/health`: liveness, HTTP 200 when the process can respond; no network probe necessary. Minimal JSON, no sensitive details.
- `GET /api/ready`: readiness, HTTP 200 when required MongoDB and Valkey probes succeed, 503 otherwise; probes must have bounded deadlines and safe public error messages. A cache outage may temporarily mark readiness false; later milestones must define degraded trading behavior explicitly.
- Add meaningful `npm run dev`, `npm start`, `npm test` scripts, optionally separate unit/integration scripts. Preserve existing user work and lockfile.
- Tests: real local MongoDB replica set and Valkey healthy-path integration tests, liveness, readiness failure paths (inject controlled unavailable dependencies rather than stopping system services), invalid config, 404, safe error response, malformed JSON, and shutdown behavior where feasible. Test app imports do not start listeners. Use isolated test DB and keys. No destructive cleanup of development data.
- Document run/test commands and prerequisites in README or ENVIRONMENT.md; update actual status truthfully.

Acceptance: `npm test` runs real tests and reports actual results; local `npm run dev` starts successfully; health and readiness return documented statuses; startup failure is bounded and cleans up; no secrets tracked; folder responsibilities respected. If a tool restriction prevents a check, report it instead of claiming success. Stop here and provide the milestone report. No auth, wallets, stock models, trading, sockets or workers yet.

## 3. Domain model and data design (future milestones)

Design explicit Mongoose schemas, enums, validation, unique constraints and query indexes. Document fields and index tradeoffs before implementing each module. Suggested collections:

| Collection | Core responsibility |
|---|---|
| users | Identity, normalized unique email, password hash, role, status |
| sessions | Refresh token hash, family/session identifiers, expiry and revocation |
| wallets | Unique user, available and reserved cash |
| stocks | Unique symbol, trading status, reference and last trade prices, sequencing |
| holdings | Unique user+stock, available/reserved quantities, remaining total cost basis |
| orders | Owner, symbol, side, type, quantities, limit/budget, arrival sequence, state |
| trades | Immutable execution ID, maker/taker orders, quantity, price, timestamp |
| ledger | Immutable application-level cash journal entries and balanced postings |
| outbox | Unique event IDs, committed payload, delivery state and retry metadata |

Add durable idempotency/command records, per-symbol sequencing or other collections if required by the chosen correctness model. Use unique `(userId, idempotencyKey)` for order submission; scope keys by operation where appropriate. Bind keys to normalized request payloads, returning the prior result for the same key/payload and a conflict for different payloads. Do not use timestamps alone to determine FIFO. Add a unique execution identifier preventing duplicate settlement. Index open orders by symbol, side, price and arrival sequence; histories by owner/time and trades by symbol/time. Review actual query plans.

## 4. Authentication and authorization

Registration, login, logout, JWT short-lived access tokens, refresh token rotation, revocation, session expiry and refresh-token reuse detection. Use maintained password hashing (Argon2id or bcrypt with documented settings). Store only hashed refresh tokens; protect token family rotation from concurrent reuse. Register user, wallet and starting ledger allocations atomically. Roles USER/ADMIN; registration cannot set role or arbitrary balance. Admin provisioning must be explicit and secure. Protected routes enforce ownership and role; never expose password hashes or sensitive sessions. Rate limit authentication. Document token storage, expiry, CSRF and revocation tradeoffs before wiring frontend cookies or bearer tokens.

Registration now creates the user, wallet and opening cash journal in one transaction. It is enabled in production mode over the configured HTTPS transport. Direct loopback development still requires an explicit opt-in. See the [authentication API contract](openapi.auth.yaml), [security policies](SECURITY.md) and [data design](DATABASE.md).

## 5. Wallet, ledger and holdings

Use integer paise for all settlement values; JavaScript Numbers only within checked safe-integer bounds, or an explicitly designed alternative integer representation with safe API serialization. Validate multiplication, addition and subtraction as well as inputs. Never calculate authoritative prices, quantities or balances from untrusted client data.

Cash accounts track available and reserved funds. Holdings track available and reserved integer shares. Buy reservations transfer available to reserved; cancellation releases remaining reserve. Sell reservations move available shares to reserved shares. Use a double-entry cash journal with explicit system issuance accounts for starting allocations; record transfers between available/reserved accounts and buyer/seller cash accounts. Journal postings must balance per transaction. Track share allocations and transfers audibly with immutable records or an explicit share journal. No negative user cash/share balances, no unaudited resets or direct balance overwrites. Reconcile materialized balances and holdings to the authoritative journal and recorded stock issuance. Restrict normal application code from editing/deleting completed trades and journal entries.

Milestone 3 implements the cash portion of this section with a read-only balance and paginated transaction API. The [wallet API contract](openapi.wallet.yaml), [database and migration design](DATABASE.md#explicit-legacy-migration), and [transaction and recovery notes](CONCURRENCY.md) describe the implemented behavior.

## 6. Market data and stock administration

Twenty initial listings via an idempotent seed script. Admins manage stock listings, trading status and explicit simulated liquidity accounts. A second seed run must not duplicate funds, shares or orders. Document how initial orders enter the same matching pipeline as ordinary orders. Expose market depth, best bid/ask, last trade, volume, historical trade data, and OHLCV candles aggregated from committed executions. Suspended stocks accept no new trades; define whether existing orders can be cancelled (MVP: allow owner cancellation). Do not advertise simulated prices as real-time exchange prices.

## 7. Order lifecycle and trading rules

Support LIMIT BUY, LIMIT SELL, MARKET BUY, MARKET SELL; no modification in MVP (cancel and replace). Input: symbol, side, type, quantity, price for limit, maximum total spend for market buy, idempotency key. Reject invalid combinations, non-integers, zero/negative values, unknown/suspended symbols and overflow.

States: PENDING (durably accepted, awaiting processing), OPEN, PARTIALLY_FILLED, FILLED, CANCELLED, REJECTED. Define transition table, terminal states, reject/cancel reason and timestamps. Validate every transition. For example, a partial fill followed by cancellation is CANCELLED with nonzero filled quantity. Maintain originalQty = filledQty + remainingQty + cancelledQty for accepted orders; terminal orders have zero remaining quantity (explicitly document representation for rejected orders). Track total execution value.

- Limit buy reserves quantity × limit price. After a fill at a better price, release the unused per-share reservation; retain only the reserve required for the remaining quantity.
- Market buy requires a maximum total spend. Reserve it, fill only whole shares affordable within the remaining budget, release unused funds; cancel unfilled remainder.
- Sells reserve required shares; no selling more than available. Unfilled market sells are cancelled and released. Limit orders remain open until filled/cancelled.
- Price-time priority: highest bid, lowest ask; FIFO at equal price by deterministic durable arrival sequence. Execute at resting (maker) order's price. Limit orders only cross eligible prices.
- Prevent self-trades: if the next eligible resting order is owned by the incoming user, cancel incoming remaining quantity and release its unused reserve. Do not skip the resting order to trade at a worse price. Already committed fills remain valid.
- Empty book or insufficient liquidity: immediate-or-cancel behavior for market orders; resting limit orders remain open.
- Cancellation and execution must serialize together for each symbol, and cannot release already consumed reservations. Repeated cancel requests must not release funds twice.

## 8. Matching engine and concurrency architecture

Implement a custom deterministic matching engine with bid/ask price levels and FIFO queues. Do not import a third-party matching engine. Document complexity of insert, cancel, best-price access and multi-level execution; choose a practical data structure and honestly describe costs. The pure engine should produce candidate fills from inputs without making financial database writes. Revalidate candidate state during settlement. MongoDB owns durable orders and trades; rebuild any derived order book from committed state after restart.

Choose and document a robust per-symbol serialization design before implementation: durable ordered commands or a versioned/fenced database-backed mechanism that prevents two writers from settling the same symbol concurrently. Submission, matching and cancellation share this mechanism. In-memory locks or Valkey leases alone cannot prove correctness across processes/restarts. Any single-process MVP restriction must be explicit, enforced and tested; do not claim multi-instance safety without proof. Different symbols can contend over the same wallet: conditional atomic updates and MongoDB transaction conflict handling are mandatory.

Each individual execution atomically updates buyer/seller wallets, buyer/seller holdings, both orders, unique trade, cash/share journal records, stock last price/volume if maintained, and durable outbox event. Reservation and order creation are atomic. Cancellation and release are atomic. Use a single Mongoose session per transaction, sequential operations, conditional guards and bounded transient retry handling. Unknown commit results must be resolved through transaction commit retry and durable operation IDs, not blind repetition. Document crash recovery before/after each commit and how pending orders resume without double fills. Preserve order priority across recovery.

Financial invariants: no negative balances or holdings; no overfilled orders; every cash movement balanced and auditable; shares and cash conserved except documented issuance; no duplicate trade settlement; no publication of uncommitted state; committed state survives restart. Test violations adversarially.

## 9. Portfolio

Available and reserved shares, weighted-average acquisition cost, total cost basis, realized/unrealized P&L, current valuation, trade and performance history. Use last trade price or clearly identified opening reference when no trade exists. Track total remaining cost basis in integer paise; on partial sell allocate a documented integer portion (e.g. floor of remaining basis × sold quantity / prior quantity using checked integer arithmetic), with all residual basis assigned on the final disposal. Preserve cost-basis conservation. Never use rounded displayed average as authoritative cost. Include reserved shares in owned quantity/valuation exactly once.

## 10. Real-time events and background work

Socket.IO: live public quotes, market depth/trades, private order and portfolio updates; authenticate connections and authorize each private subscription. Never broadcast private account data. Reconnect with snapshot/resync and event IDs; document gap handling and ordering. Financial events published after commit via transactional outbox. Delivery is at-least-once; deduplicate consumers by stable event ID. Worker crash after publish may cause duplicates, never duplicate settlement.

Valkey cache and BullMQ for suitable asynchronous outbox delivery, candle aggregation, maintenance and reconciliation. Document selected Redis client compatibility and connection settings. Bounded retries, backoff, idempotent consumers and failed-job handling. Namespace keys per environment. Valkey is not the source of truth; outage may degrade service or temporarily pause matching, but never corrupt finances or lose committed operations. Recover backlog from durable database records.

## 11. REST API and security

Version business endpoints under `/api/v1/`; health endpoints remain unversioned. Define OpenAPI contracts and examples before/alongside each module. Suggested groups:

| Method / path (relative to /api/v1) | Purpose |
|---|---|
| POST /auth/register, /auth/login, /auth/refresh, /auth/logout | Sessions |
| GET /wallet, /wallet/transactions | Own funds and history |
| GET /stocks, /stocks/:symbol | Listings and quote |
| GET /stocks/:symbol/order-book, /stocks/:symbol/candles | Market data |
| POST /orders | Idempotent submit |
| GET /orders, /orders/:id | Own orders |
| POST /orders/:id/cancel | Idempotent cancel |
| GET /trades | Own executions |
| GET /portfolio | Own holdings and P&L |
| /admin/stocks, /admin/audit | Restricted administration |

Use consistent JSON success/error contracts, proper HTTP codes (400/401/403/404/409/429/503 as applicable), bounded pagination, input validation, request IDs and stable error codes. An accepted asynchronous order must not be misrepresented as executed; document 202 vs synchronous response semantics. Never leak private order or wallet data. Use Helmet, explicitly configured CORS when frontend exists, body size limits, rate limits, field allowlists, safe queries (no passing raw user objects to Mongoose filters), JWT verification, secure secrets, least privilege. Validate every monetary and state transition request. No production deployment until threat model and security review completed.

## 12. Tests and acceptance scenarios

Vitest and Supertest; separate unit, integration and concurrency suites. Use isolated test database, distinct Valkey namespace and actual MongoDB replica-set transactions for correctness. Deterministic fixtures; no destructive cleanup of development data. Tests must assert invariants, not merely HTTP status.

- Infrastructure: config validation, startup/shutdown, dependency readiness, errors, cache outages.
- Auth: duplicate registration, invalid passwords/tokens, expiration, refresh rotation/reuse/concurrency, unauthorized access, ownership, admin privilege escalation.
- Validation: invalid symbols, prices, quantities, spending caps, unsafe integers, overflow, unknown input fields, suspended stocks.
- Wallet/ledger: allocation, reserve/release, insufficient funds/shares, atomic rollback, reconciliation, duplicate requests.
- Matching: price priority, FIFO, resting price, partial and full fills, multi-level execution, no crossing, empty book, market spending cap, self-trade prevention, price improvement, cancelled remainder, valid/invalid transitions.
- Concurrency: simultaneous buys across different stocks sharing a wallet; simultaneous sell orders sharing holdings; multiple takers competing for one maker; same-price arrival ordering; concurrent cancellation and execution; duplicate submissions with same and different payload; transient transaction conflicts; uncertain commit result recovery; process crash before and after commit; outbox retries; replay after restart. Assert no negative balances, no oversells, no overfills, conservation and no duplicate settlement.
- Portfolio: partial sell, complete liquidation, cost-basis rounding residual, valuation with reserved shares, no trade price yet.
- Events/jobs: unauthorized socket subscription, reconnect/resync, duplicate event delivery, worker retry, cache outage and recovery.

## 13. Performance and operational goals

Targets, NOT achieved benchmarks: 1,000 concurrent simulated users; 100 submitted orders/sec; P95 API response latency below 200 ms for a documented workload; zero balance inconsistencies and duplicate settlements. Measure HTTP acceptance separately from matching/settlement latency. Record hardware, dataset, warmup, duration, workload distribution, concurrency, throughput, errors and percentile latencies. Use k6 scripts and real results. Avoid claiming production-scale guarantees from local-only tests. Structured logs, request durations, connection health, queue depth/retry metrics, error reporting and graceful shutdown. Add MongoDB indexes based on real query patterns. Keep documentation of known limits.

## 14. Milestones and documentation

Proceed only upon owner authorization, test each milestone and stop:

1. Foundation (section 2).
2. Authentication and authorization, user/session schema; coordinate atomic initial wallet allocation with milestone 3 (registration should not be publicly usable with incomplete financial initialization).
3. Wallet, ledger, holdings and atomic registration/initial allocation.
4. Stocks, explicitly allocated simulated liquidity accounts and idempotent seed.
5. Order management, reservation, durable sequencing, state transitions and cancellation.
6. Pure matching engine and deterministic algorithm tests.
7. Atomic settlement and integrated matching/cancellation, concurrency and recovery tests. Do not enable trading before this is complete.
8. Portfolio and market history/OHLCV.
9. Socket.IO, transactional outbox delivery, Valkey/BullMQ workers, reliability.
10. Security hardening, full integration/concurrency audit and k6 load tests.
11. Documentation, reproducibility and deployment planning (no frontend implementation here).

Maintain README and relevant docs incrementally: HLD, LLD, DATABASE, API/OpenAPI, MATCHING_ENGINE, CONCURRENCY, SECURITY, EDGE_CASES, TESTING, ENVIRONMENT, ARCHITECTURE_DECISIONS. Include Mermaid diagrams for architecture, state transitions, data relationships and transaction sequences when useful. Do not create empty docs or label planned features as completed. Record design decisions, alternatives, actual test results and limitations.

Definition of done for the complete backend: functioning authenticated simulated trading, auditable atomic settlement, tested matching and concurrency/recovery invariants, secure API, reliable events, reproducible setup, documented actual benchmarks, and no known unresolved critical financial correctness bugs. A public demo and frontend are future work, not a milestone 1 acceptance condition.
