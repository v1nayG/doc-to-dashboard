# DocDash — Data Protection & Encryption Specification

Companion to [ARCHITECTURE-SAAS.md](./ARCHITECTURE-SAAS.md) §8. Defines how
customer data is protected in transit, at rest, in use, in backups, on the
desktop, and when deleted — and which phase delivers each control. Every
control has an owner epic and a verification method; "encrypted" is never
claimed without a test or an audit artifact.

---

## 1. Data classification

| Class | Examples | Minimum controls |
|-------|----------|------------------|
| **C1 Public** | Marketing pages, docs | TLS |
| **C2 Internal** | Logs without PII, metrics, flags | TLS, at-rest encryption, access control |
| **C3 Confidential (customer data)** | Uploaded files, Parquet versions, dashboards, analyses, generated artifacts, chat/Analyst sessions, email/WhatsApp content | TLS, KMS at-rest, tenant scoping, audit, retention, per-org keys for enterprise |
| **C4 Secret** | Passwords, refresh tokens, OAuth tokens (Gmail/Graph), connector credentials, API keys, webhook secrets, MCP client secrets, SSO certificates, encryption keys | Hashing (passwords/API keys) or envelope encryption with field-level keys, never logged, rotation, HSM-backed root keys |

Classification is recorded on models (`dataClass` on schema definitions) so
logging redaction, backup policy, and retention jobs can act on it.

---

## 2. Encryption in transit

- TLS 1.2+ everywhere external (Cloudflare edge, ALB); TLS 1.3 preferred;
  HSTS preload; modern cipher suites only; certificate automation (ACM /
  Cloudflare).
- **Edge → origin**: Cloudflare authenticated origin pulls (mTLS) so the ALB
  accepts only Cloudflare.
- **Inside the VPC**: TLS to MongoDB Atlas, Redis (in-transit encryption +
  AUTH), RDS/Aurora (`sslmode=verify-full`), Qdrant, S3 (VPC endpoint,
  TLS-only bucket policy), EventBridge/SQS. Service-to-service calls
  (realtime, sandbox control, future extracted services) use TLS with
  service identities (ECS Service Connect / mTLS when extracted in P6).
- **Outbound** (AI providers, connectors, email/WhatsApp APIs, MCP servers):
  TLS with certificate validation enforced; no `rejectUnauthorized: false`
  anywhere (lint rule + CI grep).
- **Desktop ↔ cloud**: TLS with certificate pinning for the updater manifest
  and signed update packages.

Verification: SSL Labs A+ on all hosts; CI test that every DB/Redis
connection string in config enforces TLS; quarterly cipher review.

---

## 3. Encryption at rest

### 3.1 Platform layer (Phase 1)

| Store | Mechanism | Key |
|-------|-----------|-----|
| S3 (uploads, lake, artifacts, scratch, inbound, backups) | SSE-KMS, bucket keys enabled, default encryption enforced by policy, deny unencrypted PUT | `docdash-<env>-s3` CMK (per-org CMK for enterprise, see §5) |
| MongoDB Atlas | Provider at-rest encryption + **Encryption at Rest with customer KMS** (AWS KMS integration) | `docdash-<env>-atlas` CMK |
| Redis (ElastiCache) | At-rest encryption enabled; in-transit; no persistent customer data beyond TTL caches/queue payloads (payloads carry references, not file content) | AWS-managed/CMK |
| RDS/Aurora (if adopted) | Storage encryption with CMK; encrypted snapshots | `docdash-<env>-rds` CMK |
| Qdrant / Atlas Vector Search | Volume encryption (managed) + payload minimization (chunk text stored encrypted field-level when classified C3 by org policy, P6) | provider / CMK |
| EBS/NVMe scratch on EC2/ECS (DuckDB spill, render temp) | Encrypted volumes; scratch wiped per job; ephemeral storage encrypted by default on Fargate | AWS-managed |
| CloudWatch Logs, OpenSearch | KMS-encrypted log groups/domains | CMK |
| Backups (Atlas continuous, S3 versioning/replication, RDS snapshots) | Encrypted with the same or DR-region CMK; cross-region copies re-encrypted | CMK per region |

### 3.2 Application (field-level) encryption — C4 secrets (Phase 1 → 3)

- **Envelope encryption** via a `CryptoService`: data keys generated per
  record (AES-256-GCM), wrapped by a KMS CMK (`docdash-<env>-app-fields`);
  stored as `{ v, keyId, iv, ct, tag, dek }`. Decrypt only in the service that
  needs it; never returned by APIs; redacted in logs.
- Fields: OAuth refresh/access tokens (Google/GitHub login, Gmail/Graph
  mailboxes), connector credentials, WhatsApp/Meta tokens, SMTP creds, MCP
  client secrets, webhook signing secrets, SSO private keys, Stripe-related
  secrets (where not fully delegated to Stripe).
- **Hashing**: passwords (argon2id, tuned params), API keys and personal
  access tokens (SHA-256 with prefix for lookup; show once), embed tokens
  (signed JWT, short-lived).
- **Deterministic encryption / blind indexes** only where lookup on an
  encrypted value is needed (e.g., linked WhatsApp phone numbers →
  HMAC-SHA-256 blind index with a dedicated key).
- Key rotation: CMK annual auto-rotation (KMS); data-key re-wrap job
  (`maintenance` queue) on CMK rotation or compromise; versioned ciphertext
  (`v`) allows multi-key decrypt during rotation.

### 3.3 Customer content (C3) — optional additional layers

- **Per-org CMKs (P6)**: enterprise orgs get dedicated KMS keys for S3
  prefixes, field-level DEKs, and (where supported) database-level keys;
  IAM key policies scope usage to the org's workloads.
- **BYOK / customer-managed keys (P6)**: org supplies a KMS key (cross-account
  grant) or external key via AWS KMS External Key Store; revocation by the
  customer makes their data unreadable (documented behaviour and runbook).
- **Client-side encryption option (P5 desktop, P6 web)**: desktop projects
  uploaded to the cloud can be encrypted client-side with a user/org key
  before upload (sealed project mode); cloud features that need plaintext
  (Analyst, docgen) are disabled for sealed projects and the UI states this
  clearly.

---

## 4. Encryption and protection in use

- **Sandbox**: datasets delivered to Python runners as temporary copies over
  TLS from S3 (presigned, ≤ 15 min), scratch encrypted, wiped on exit; no
  secrets in env; memory not shared across tenants (one task per execution).
- **DuckDB query service**: per-request connections; spill files on encrypted
  NVMe; result cache objects encrypted (S3 SSE-KMS / Redis at-rest).
- **AI providers**: data minimization (schemas, profiles, bounded samples),
  PII redaction option (P2), org provider allowlists and regional endpoints
  (P6), zero-retention/no-training terms recorded per provider; "what will be
  sent" preview (desktop P5, web P6).
- **Confidential computing** (evaluate in P6, ADR): AWS Nitro Enclaves for
  key operations/BYOK unwrap and, if demanded, for sandbox execution of
  highly regulated tenants. Not committed; evaluation only.
- **Memory hygiene**: secrets held as `Buffer`s zeroed after use where
  practical; no secrets in error objects; crash dumps disabled in prod
  containers.

---

## 5. Key management

| Item | Design |
|------|--------|
| Root of trust | AWS KMS (FIPS 140-2 L3 HSM-backed); separate CMKs per purpose and environment: `s3`, `atlas`, `rds`, `app-fields`, `blind-index`, `backups`, `logs`, `signing` (artifacts/embeds/webhooks) |
| Access | IAM key policies + grants per ECS task role; no human decrypt in prod (break-glass role with MFA + audit); CloudTrail on every KMS call; alerts on anomalous use |
| Rotation | CMK auto-rotation (annual); DEK re-wrap job; API key/webhook secret rotation UI; OAuth tokens refreshed/rotated per provider; TLS certs automated; documented emergency rotation runbook (≤ 4 h to rotate all app-level keys) |
| Secrets delivery | AWS Secrets Manager → ECS task env at start (no secrets in images, task definitions, or repo); local dev uses `.env` with dummy values + MinIO/KMS-local (`local-kms`) |
| Separation of duties | Infra admins cannot read app DEKs; app roles cannot alter key policies; Terraform changes to key policies require two approvals |
| Desktop | Windows DPAPI / Credential Manager for cloud tokens and API keys; SQLCipher for the local SQLite metadata DB; optional project-level encryption (AES-256-GCM, key derived via Argon2id from passphrase or stored in Credential Manager) |

---

## 6. Data lifecycle: retention, deletion, crypto-shredding

- Retention policies per workspace/org (uploads, versions, artifacts,
  sessions, deliveries, logs) executed by maintenance jobs; legal hold
  override (P6).
- Deletion cascade (P1 baseline): Mongo docs → S3 objects (all versions) →
  vector points → Redis caches → queue jobs cancelled → search indexes;
  completion verified by a post-delete scan and recorded in the audit log.
- **Crypto-shredding** (P6): for per-org/BYOK tenants, org deletion
  schedules KMS key deletion (7–30 day window) after object deletion,
  guaranteeing unreadability of any residual copies (backups, replicas).
- Backups: encrypted; restore drills verify decrypt path; backup retention
  aligned with policy; deleted-tenant data expires from backups within the
  documented window (stated in DPA).
- DSAR export (P6): encrypted archive (password or recipient key) delivered
  via expiring link.

---

## 7. Verification, evidence, and compliance mapping

| Control | Evidence / test | Phase |
|---------|-----------------|-------|
| TLS-only buckets, default SSE-KMS | AWS Config rules + CI Terraform policy tests (OPA/Conftest) | 1 |
| No plaintext C4 fields | Schema lint: fields tagged `dataClass: C4` must use `Encrypted*` types; integration test writes/reads through `CryptoService`; grep for raw token storage | 1 |
| Logs free of secrets/PII | pino redaction paths + nightly log scanner with regex set (tokens, emails, phone) | 1 |
| Encrypted connections | Boot-time assertion fails if any datastore URL lacks TLS | 1 |
| KMS usage anomalies | CloudTrail → alerts | 1 |
| Key rotation | Rotation job tests; audit trail of rotations; annual tabletop | 3 |
| Sandbox isolation | Escape/network/filesystem test suite | 3 |
| Per-org keys/BYOK | Tenant test: revoking a BYOK grant → reads fail, writes fail, alerts fire; restoration path | 6 |
| Crypto-shredding | Delete-org drill with backup restore attempt proving unreadability | 6 |
| Desktop local encryption | Automated test opens the SQLite DB without key → fails; DPAPI round-trip test | 5 |
| Compliance mapping | Controls mapped to SOC 2 CC6.x, ISO 27001 A.8/A.10, GDPR Art. 32; evidence auto-collected | 6 |

---

## 8. Phase delivery summary

| Phase | Encryption & data-protection deliverables |
|-------|-------------------------------------------|
| 1 | E1.15: TLS everywhere incl. internal stores, S3 SSE-KMS + TLS-only policies, Atlas KMS at-rest, Redis in-transit/at-rest, `CryptoService` envelope encryption for all C4 fields (OAuth tokens, secrets), argon2id passwords, hashed API keys, Secrets Manager, log redaction, data-classification tags, deletion cascade verification, Config/OPA policy tests |
| 2 | PII redaction option before provider calls; signed artifact/embed tokens with `signing` CMK; Analyst session content classified C3 and covered by retention |
| 3 | E3.12: key rotation automation (CMK rotation + DEK re-wrap job), connector/mailbox credential vault with per-record DEKs and blind indexes, sandbox data-handling controls, backup encryption drills, emergency rotation runbook, security headers/CSP audit |
| 4 | WhatsApp/MCP/webhook secrets under the vault; blind-indexed phone numbers; connector egress TLS validation; MCP OAuth tokens encrypted; audit of all secret access |
| 5 | E5.10: desktop — SQLCipher metadata DB, DPAPI/Credential Manager for tokens, optional project encryption, sealed (client-side encrypted) project upload, signed/pinned updater |
| 6 | E6.12: per-org CMKs, BYOK (KMS grants / External Key Store), crypto-shredding on org deletion, encrypted DSAR exports, vector payload field-level encryption by policy, Nitro Enclaves evaluation ADR, compliance evidence automation (SOC 2 / ISO 27001 / GDPR Art. 32), DPA-ready documentation |
