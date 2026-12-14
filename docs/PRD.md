
# TradeForge — Product Requirements Document

**Version:** 1.0
**Status:** Initial specification

## 1. Project Overview

TradeForge is a simulated stock exchange where users trade virtual stocks using virtual currency through an independently developed order-matching engine.

The objective is to demonstrate production-oriented full-stack engineering, financial transaction processing, concurrency management and real-time communication.

## 2. Core Features

### Authentication
- User registration and login.
- Secure password hashing.
- Access and refresh tokens.
- Session management.
- Role-based authorization.

### Virtual Wallet
- Initial balance of ₹10,00,000 per user.
- Available and reserved balances.
- Transaction history.
- Financial ledger.
- Prevention of double spending.

### Stock Market
- 20 simulated Indian stocks initially.
- Real-time traded prices.
- Historical price charts.
- Market depth.
- Bid and ask prices.
- Trading volume.

### Order Management
- Market buy and sell orders.
- Limit buy and sell orders.
- Order cancellation.
- Partial order execution.
- Order history.
- Unique order identifiers.

### Matching Engine
- Price-time priority.
- Automatic buyer-seller matching.
- Partial and complete execution.
- Prevention of self-trading.
- Concurrent order processing.
- Atomic financial settlement.

### Portfolio
- Stock holdings.
- Average acquisition price.
- Realised and unrealised profit/loss.
- Portfolio valuation.
- Performance history.

### Real-time Communication
- Live stock prices.
- Order status updates.
- Trade notifications.
- Order book updates.
- WebSocket reconnection and state recovery.

### Administration
- Manage listed stocks.
- Seed initial market liquidity using simulated trading accounts.
- Monitor trading activity.
- Suspend trading.
- Review system and financial audit logs.

## 3. Trading Rules

1. All monetary values are represented as integer paise.
2. Users cannot spend more than their available balance.
3. Users cannot sell more shares than they own and have available.
4. Buy orders reserve the required funds.
5. Sell orders reserve the required shares.
6. Higher-priced buy orders receive priority.
7. Lower-priced sell orders receive priority.
8. Orders at identical prices follow arrival priority.
9. Trades execute at the resting order's price.
10. Market buy orders require a maximum spending limit.
11. Unfilled market order quantities are cancelled immediately.
12. Unfilled limit orders remain open until filled or cancelled.
13. Cancellation releases unused reserved funds or shares.
14. Self-trading is prohibited; cancel the incoming order's remaining quantity when it would self-match.
15. Completed trades cannot be modified or deleted.
16. Stock prices update from actual simulated trades, not arbitrary frontend input.
17. Trading operates continuously during the MVP.
18. Brokerage, taxes and exchange fees are excluded initially.

## 4. Critical Edge Cases

- Insufficient wallet balance.
- Insufficient stock holdings.
- Negative or zero order quantities.
- Invalid stock symbols.
- Duplicate order requests.
- Simultaneous orders against the same balance.
- Simultaneous orders against the same shares.
- Multiple orders competing for the same liquidity.
- Order cancellation during execution.
- Partial fills followed by cancellation.
- Market orders without sufficient liquidity.
- Market buy orders exceeding their spending limit.
- Database failure during settlement.
- Server crash during order processing.
- WebSocket disconnection.
- Unauthorized access.
- Expired authentication tokens.
- Integer overflow during monetary calculations.

## 5. System Guarantees

- Wallet balances must never become negative.
- Stock holdings must never become negative.
- An order cannot execute beyond its requested quantity.
- Every financial movement must have a ledger record.
- Funds and shares must be conserved, except for explicitly recorded initial allocations.
- Duplicate requests must not create duplicate financial transactions.
- Financial settlement must be atomic.
- Trade notifications must not announce uncommitted transactions.
- Committed trading data must survive server restarts.

## 6. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React |
| Backend | Node.js, Express |
| Database | MongoDB Replica Set |
| Cache | Valkey |
| Real-time | Socket.IO |
| Job processing | BullMQ |
| Authentication | JWT |
| Testing | Vitest, Supertest |
| Load testing | k6 |
| Version control | Git, GitHub |
| CI/CD | GitHub Actions |

## 7. Performance Targets

These are measurable engineering goals, not achieved benchmarks.

- 1,000 concurrent simulated users.
- 100 submitted orders per second.
- API response latency below 200 ms at the 95th percentile under the defined test workload.
- Zero duplicate financial settlements.
- Zero balance inconsistencies during concurrency tests.

## 8. Out of Scope

- Real-money trading.
- Real stock exchange integration.
- Live brokerage services.
- Futures and options.
- Margin trading.
- Short selling.
- Cryptocurrency.
- Regulatory compliance certification.

## 9. Definition of Done

- Functional trading platform.
- Working order-matching engine.
- Automated unit and integration tests.
- Successful concurrency and load tests.
- Complete API documentation.
- System architecture documentation.
- Database schema documentation.
- Security validation.
- Publicly accessible demonstration.
- Reproducible development environment.
