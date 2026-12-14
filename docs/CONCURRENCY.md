# Cash transaction concurrency and recovery

Wallet updates and journal inserts run sequentially in a primary MongoDB transaction with snapshot reads and majority commit acknowledgement. A wallet mutation compares the current available balance, reserved balance and sequence before writing the checked successor. Competing updates to the same wallet must contend on that document. A retry reads a fresh snapshot and repeats the funds and idempotency checks. Valkey does not participate in the operation. [MongoDB Node.js transaction guide](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/)

```mermaid
sequenceDiagram
    participant Client
    participant Registration
    participant MongoDB
    Client->>Registration: Submit email and password
    Registration->>Registration: Validate and hash password
    Registration->>MongoDB: Begin transaction
    Registration->>MongoDB: Insert user with unique email
    Registration->>MongoDB: Insert funded wallet with unique user ID
    Registration->>MongoDB: Append opening journal with issuance counterpart
    alt Commit confirmed
        Registration->>MongoDB: Commit with majority acknowledgement
        Registration-->>Client: 201 with profile
    else A write fails
        Registration->>MongoDB: Abort transaction
        Registration-->>Client: Safe error response
    end
```

```mermaid
sequenceDiagram
    participant Caller
    participant WalletService
    participant MongoDB
    Caller->>WalletService: Submit stable operation key and amount
    WalletService->>MongoDB: Begin or join active transaction
    WalletService->>MongoDB: Read receipt by transaction ID
    alt Identical journal already exists
        WalletService-->>Caller: Return original receipt
    else New operation
        WalletService->>MongoDB: Read wallet and validate both successor balances
        WalletService->>MongoDB: Conditionally update wallet and advance sequence
        WalletService->>MongoDB: Append balanced journal in the same session
        WalletService->>MongoDB: Commit if owning the transaction
        WalletService-->>Caller: Return receipt
    end
```

The transaction runner allows up to five body attempts for labelled transient errors or eligible uniqueness races. For an uncertain commit, it retries only the same commit up to five times. If acknowledgement remains unavailable, an owned operation checks the durable journal for its stable transaction ID. Registration can also confirm its original user ID and opening journal. Absence of a receipt is inconclusive. The application returns `503 TRANSACTION_OUTCOME_UNKNOWN` in that case. A caller may repeat a wallet operation with the original key and unchanged instructions. An HTTP registration retry cannot duplicate either the account or opening capital because the normalized email is unique. If the prior signup committed, the retry returns the duplicate-email response and the user can sign in.

Caller-supplied sessions must already be in a transaction on the same connection. A failed composed wallet operation aborts the session. The outer owner is responsible for committing, retrying and confirming the complete unit of work. Service results obtained inside the transaction are provisional until that commit succeeds. Future settlement can debit reserved cash and credit the counterparty inside one transaction, using separate stable operation keys. The paired clearing postings then net to zero.

The native tests exercise contention and rollback on a replica set. Commit acknowledgement loss is injected after a real commit. Primary elections and live network partitions remain unverified.
