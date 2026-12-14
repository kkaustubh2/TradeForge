# Authentication security

## Passwords and authorization

Registration accepts an email address and a password of 15 to 128 Unicode characters, up to 512 UTF-8 bytes. Passwords are salted and hashed with Argon2id using 19 MiB of memory, two passes and parallelism of one. Failed login uses the same public response for an unknown email, a wrong password or a disabled account. Unknown-account requests also perform an Argon2id verification against a dummy hash. [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#argon2id)

Registrations create `USER` accounts. The protected profile reads only the authenticated account. Authorization reads the current role and account status from MongoDB on every protected request. An administrator must be provisioned by a trusted database operator through an audited maintenance procedure that verifies the target identity, revokes its sessions and promotes its exact user record. Keep the application offline during this change and require a fresh login when it returns. Public requests have no role-change operation.

## Credentials, lifetime and replay

Login and refresh return an access JWT and an opaque refresh token in a `Cache-Control: no-store` JSON response. Send the JWT in `Authorization: Bearer <access-token>` for the profile. Send the refresh token in the same header for refresh and logout. Treat both as secrets. Use memory or an OS-backed credential store and redact these headers and credential responses at proxies and HTTP clients. Cookie-based browser storage is deferred. Explicit bearer headers avoid automatically attached cookie credentials. JavaScript that can read tokens can still steal them through XSS.

An access JWT uses HS256 with a deployment-specific, 32-byte random key. It contains an issuer, audience, account ID, session ID, token ID and issue and expiration times. Its advertised lifetime is 15 minutes. Family expiry, revocation or a disabled account can invalidate it sooner. Key replacement invalidates existing access JWTs. Any still-valid refresh families can obtain JWTs under the new key unless the operator also revokes them.

Each login creates a refresh family with a seven-day absolute expiry and up to 1,024 successful rotations. The service stores SHA-256 digests of the current refresh token and of previously used ones. Reuse of any previously spent token revokes that family, including the access token returned by a concurrent winning refresh. A guessed secret for a known family ID has no revocation effect. Logout revokes the identified family and repeat logout remains safe. Serialize client refresh requests. If a refresh response is lost and the original refresh token is retried, the user must sign in again. [RFC 9700 refresh token rotation and replay detection](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14.2)

## Transport and rate limits

Production auth requires HTTPS. The server supports one HTTPS reverse proxy connected over loopback, enabled by `AUTH_TRUST_LOOPBACK_PROXY=true` with a loopback `HOST`. The proxy must overwrite `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` from the trusted connection and keep the backend port private. Local development and isolated tests can use HTTP directly over loopback. Keep development listeners private. [Express reverse proxy guide](https://expressjs.com/en/guide/behind-proxies/)

Valkey enforces fixed windows. Registration allows 10 requests per minute per IP address. Login allows 30 per minute per IP address and 10 per 15 minutes per normalized email. Refresh and logout each allow 60 per minute per IP address. Counter keys use keyed digests and expire automatically. Auth submissions fail with `503` if the limiter is unavailable. A blocked request returns `429` and a `Retry-After` header. Fixed windows allow bursts at window boundaries, and shared addresses can share a quota.

## Release limits

Registration provisions the wallet and opening ledger atomically. Production registration requires the existing HTTPS transport configuration and rate limits. Duplicate-email responses can disclose whether an address is registered. Live TLS termination, replica-set failover and a production threat review remain unverified. Email ownership verification, recovery, MFA and automated admin provisioning are outside this milestone.
