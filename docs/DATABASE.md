# Authentication and wallet data

| Collection | Fields | Indexes and access paths |
| --- | --- | --- |
| `users` | `_id`, `email`, `passwordHash`, `role`, `status`, `createdAt`, `updatedAt` | The unique `email` index enforces uniqueness under concurrent writes. Services trim and lowercase addresses before lookup and write. Profile reads use `_id`. |
| `sessions` | `_id` (also the refresh family ID), `userId`, `refreshHash`, `usedRefreshHashes`, `expiresAt`, `revokedAt`, `createdAt`, `updatedAt` | Rotation and access checks use the `_id` index. A TTL index on `expiresAt` removes expired families asynchronously. Every authentication query checks expiration directly. |

The startup path verifies the MongoDB writable primary and awaits model and index initialization before serving requests. Authentication reads use the primary and writes request majority acknowledgement. Each refresh family is one document so rotation is a single conditional update that replaces the current digest and records the previous digest together. Used digests are retained until family expiry, with a ceiling of 1,024 rotations. No separate index is needed for digests because lookups first select one family by its primary key.

## Wallet and cash journal

| Collection | Fields | Indexes and access paths |
| --- | --- | --- |
| `wallets` | `_id`, `userId`, `availablePaise`, `reservedPaise`, `sequence`, timestamps | The unique `userId` index enforces one wallet per user and supports owner reads and guarded writes. The total is derived from the two buckets. |
| `ledger` | `_id`, `userId`, `transactionId`, `type`, `amountPaise`, `sequence`, `postings`, `balanceAfter`, `createdAt` | The unique `transactionId` protects idempotency. A unique partial index on `{userId, type}` for `OPENING` enforces one opening journal per owner. The unique `{userId, sequence: -1}` index supports reverse history pagination and forward reconciliation. |

Each ledger document is one complete journal. A posting names either the owner's available or reserved wallet account, the global virtual issuance account, or the global clearing account. A positive `deltaPaise` is a debit into an account and a negative `deltaPaise` is a credit out of it. All postings in a journal sum to zero. System account balances are derived from postings.

| Operation | Credit (decrease) | Debit (increase) |
| --- | --- | --- |
| Opening allocation | System issuance −100,000,000 | Wallet available +100,000,000 |
| Reserve 30,000 paise | Wallet available −30,000 | Wallet reserved +30,000 |
| Release 5,000 paise | Wallet reserved −5,000 | Wallet available +5,000 |
| Debit 2,000 paise from reserved | Wallet reserved −2,000 | System clearing +2,000 |
| Credit a recipient 2,000 paise | System clearing −2,000 | Recipient wallet available +2,000 |

Every amount and stored bucket is an integer within the JavaScript safe integer range. Posting application uses exact `BigInt` arithmetic before checked conversion to numbers. Both buckets and their sum must stay nonnegative and within range. Reservation and release only redistribute funds between a user's buckets. Credit and debit use signed clearing postings. These are internal book entries. There is no real payment integration or HTTP endpoint to change balances. The application model rejects edits, deletions and bulk mutations of journal documents. Database administrators retain direct write access, so production roles must enforce separation of duties and restrict direct access.

The reconciliation service replays each user's journal in sequence from zero in a transaction snapshot. It checks continuity, the opening allocation, posting balance, each recorded post-operation balance, and the materialized wallet and sequence. It reports the first discrepancy and never repairs balances automatically. Reconciliation scans the owner's complete history and has not been load-tested. Transaction history uses an exclusive sequence cursor, defaults to 25 results and caps each page at 100. Each page reflects its own committed read.

## Explicit legacy migration

The read-only inventory of the local `tradeforge` development database found zero users and zero wallets at implementation time. Startup and login do not allocate funds to existing users. A legacy account without a wallet receives `404 WALLET_NOT_FOUND` from wallet endpoints.

From `server/`, use the development MongoDB URI in the ignored `.env`. Confirm the database with `--database`. The default dry run counts users without wallets and can be restricted to an exact user ID without exposing account details.

```sh
node src/scripts/provision-wallet.js --database tradeforge
node src/scripts/provision-wallet.js --database tradeforge --user <reviewed-user-id>
```

After an operator has reviewed and approved a specific existing account, add `--apply` to the second command. The script accepts only a matching local development database and requires one exact user ID for any write. It runs the same provisioning transaction and returns the original opening transaction ID on repeat invocation. An existing wallet without a matching opening journal must be investigated instead of funded again. Keep the transaction ID with the migration approval and use reconciliation to check the result. The migration is opt-in and no development accounts were modified during this milestone.

See the [transaction and recovery diagrams](CONCURRENCY.md) for registration and wallet mutation sequences.
