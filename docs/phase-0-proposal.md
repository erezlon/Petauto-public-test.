# PetAuto MVP: Phase 0 proposal

Status: **approved with decisions below**. The full target schema now lives in
[`design/schema-draft.prisma`](design/schema-draft.prisma). The live schema in `prisma/schema.prisma` grows one phase at a time.

### Decisions from review (2026-10-12)

| Question            | Decision                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q3 Auth             | E-mail + password. No SMS one-time codes.                                                                                                                                                                  |
| Q2 Co-owners        | One owner per pet. One person can own **any number of pets**.                                                                                                                                              |
| Q7 Languages        | Hebrew, English **and Arabic**. Localized text is stored as JSONB `{ he, en?, ar? }`, not as paired columns. The schema draft below still shows `*He`/`*En` pairs; they are converted as each phase lands. |
| Q10 Prisma          | Pinned to 7.10.0.                                                                                                                                                                                          |
| New: homeless pets  | Sponsoring pets with no home. **Decided:** only verified organizations can list them (Q-S1). Design is in `phase-1-summary.md`; built in Phase 5.                                                          |
| New: pricing        | **Decided:** a sponsorship buys a membership plan for the pet, with the sponsor as payer (Q-S2). Multi-pet pricing is per payer. Q-S3 to Q-S5 still open.                                                  |
| Delegated (Phase 3) | The architect delegated the remaining open questions. My calls are recorded in `phase-3-summary.md` § Decisions, and each can be overturned.                                                               |

Contents:

1. Folder structure
2. Data model notes (the reasoning behind the schema)
3. API endpoint list
4. Cross-cutting design (auth, RBAC, encryption, audit, i18n, errors, testing)
5. Legal and regulatory flags (decisions needed, **not** made by me)
6. Open questions for you
7. Phase plan

---

## 1. Folder structure

```
pet-auto/
├── docker-compose.yml          # postgis/postgis:16, localstack (S3+KMS), stripe-mock, api
├── Dockerfile                  # multi-stage, non-root, distroless runtime
├── .env.example                # names only, no values
├── prisma/
│   ├── schema.prisma
│   ├── migrations/             # generated + hand-edited SQL (PostGIS, GIST, audit grants)
│   ├── sql/                    # raw PostGIS queries (typed via $queryRaw / TypedSQL)
│   └── seed/                   # Israeli clinics (Jerusalem, Tel Aviv, Haifa), services, plans
├── prisma.config.ts
├── src/
│   ├── server.ts               # process bootstrap, graceful shutdown
│   ├── app.ts                  # express app factory (used by tests)
│   ├── config/                 # zod-validated env; Secrets Manager loader in AWS
│   ├── lib/
│   │   ├── logger.ts           # pino, redaction list, request-id binding
│   │   ├── errors.ts           # AppError hierarchy → RFC 9457 problem+json
│   │   ├── db.ts               # Prisma client + tx helpers
│   │   ├── crypto/             # KMS envelope encryption, DEK cache, AES-256-GCM
│   │   ├── storage/            # S3 presigned PUT/GET, key layout
│   │   ├── payments/           # Stripe client wrapper (test-mode guard)
│   │   ├── i18n/               # Localized<T>, Accept-Language resolution
│   │   ├── phone.ts            # IL phone parse/format (libphonenumber-js)
│   │   ├── money.ts            # agorot ↔ ILS, formatting
│   │   └── geo.ts              # point/radius validation, Israel bbox check
│   ├── middleware/             # requestId, authenticate, authorize, validate, rateLimit, errorHandler
│   ├── openapi/                # registry + doc builder (zod-to-openapi)
│   ├── modules/
│   │   ├── auth/               # each module: routes, controller, service, repo, schemas, policy, *.test.ts
│   │   ├── users/              # /me, profile, consents
│   │   ├── pets/
│   │   ├── clinics/
│   │   ├── records/            # visits, vaccinations, attachments, access grants
│   │   ├── audit/              # writer (used by records) + admin query
│   │   ├── rewards/            # lost reports, claims, reward state machine, stripe webhooks
│   │   ├── membership/
│   │   │   └── insurance/      # InsuranceProvider interface + NullProvider
│   │   ├── social/
│   │   └── privacy/            # export / erasure orchestration
│   ├── integrations/
│   │   └── apollo/             # isolated; own router mounted under /internal/growth, own env flag
│   └── jobs/                   # reward expiry, auto-release, export builder, erasure executor
├── tests/
│   ├── integration/            # supertest against app + real PostGIS (docker)
│   ├── fixtures/
│   └── helpers/                # auth tokens per role, db reset, stripe-mock
└── docs/
    ├── phase-0-proposal.md
    └── adr/                    # one ADR per decision made in review
```

A module never imports another module's repository. It only calls the other module's
service. This rule is enforced with `eslint-plugin-boundaries`. `integrations/apollo`
can't import from `modules/*` and the reverse is also blocked.

---

## 2. Data model notes

| Area              | Decision                                                                                                                                               | Why                                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IDs               | UUIDv7, generated in the app                                                                                                                           | Index-friendly. Doesn't leak counts the way serial IDs do.                                                                                               |
| Roles             | `User.platformRole` (USER / PLATFORM_ADMIN) plus `ClinicStaff(clinicId, userId, role VET\|CLINIC_ADMIN)`                                               | Vets and clinic admins are **scoped to a clinic**, and a vet may work at several clinics. "Owner" is not a stored role: it means the user owns that pet. |
| Vet licence       | `VetProfile.licenseNumber`, verified manually by a platform admin in the MVP                                                                           | See flag F6.                                                                                                                                             |
| Money             | Integer agorot plus `currency` (default `ILS`)                                                                                                         | No floats. Stripe uses minor units too.                                                                                                                  |
| Phones            | E.164 strings, validated as IL mobile or landline                                                                                                      | `+9725XXXXXXXX`. Display is formatted per locale.                                                                                                        |
| Bilingual text    | Paired `*He` / `*En` columns. The API returns `{ he, en }`                                                                                             | Typed, indexable, Hebrew required. A JSONB map is the alternative if we expect a 3rd language (Arabic? see Q7).                                          |
| Location          | `geography(Point,4326)` via `Unsupported`, GIST index in the migration, raw SQL `ST_DWithin` / `ST_Distance`                                           | Prisma has no PostGIS types. Using geography means radius values are in metres.                                                                          |
| Clinic hours      | Rows per day (0 = Sunday), so split shifts work. Times are in Asia/Jerusalem                                                                           | Israeli clinics commonly split shifts and close early on Friday.                                                                                         |
| Medical text      | `reasonEnc`, `diagnosisEnc`, `treatmentEnc`, `notesEnc`, `Attachment.fileNameEnc` are AES-256-GCM with a **per-pet DEK** wrapped by KMS (`PetDataKey`) | Field-level encryption. Deleting the DEK crypto-shreds the pet's medical text (see F3).                                                                  |
| Records integrity | `Visit` is append-only. A correction is a new row with `supersedesId`, and the old row is set to `AMENDED`                                             | Medical record integrity. Nothing is ever silently overwritten.                                                                                          |
| Record access     | `PetAccessGrant(petId, clinicId, canWrite, expiresAt, revokedAt)` is created by the owner                                                              | Least privilege. A vet sees a pet only through an active grant at a clinic where they are active staff (see Q1).                                         |
| Audit             | `AuditLog`: append-only (the app DB role gets INSERT/SELECT only), hash-chained, logs both ALLOWED and DENIED                                          | "Every read/write" of records, including denied attempts and issued download URLs.                                                                       |
| Rewards           | `LostPetReport` 1–1 `Reward`, plus `FinderClaim[]`, `RewardDispute[]`, `ConnectedAccount`, and `StripeEvent` for idempotency                           | An explicit state machine with optimistic locking (`version`).                                                                                           |
| Insurance         | `MembershipPlan`, `CoverageRule`, `Membership` with `partnerCode` and `externalPolicyRef`                                                              | Coverage rules are data. Underwriting and claims sit behind the `InsuranceProvider` interface.                                                           |
| Privacy           | `DataRequest(EXPORT\|ERASURE)` with a grace period. `User.status` becomes PENDING_ERASURE and then ERASED (tombstone)                                  | Right of access and erasure without breaking FKs.                                                                                                        |
| Apollo            | `ClinicLead`, no FKs into core                                                                                                                         | Isolated. It can be dropped without touching anything else.                                                                                              |

### Reward state machine

```
                 payment_intent.succeeded
AWAITING_PAYMENT ─────────────────────────► HELD ──owner accepts claim──► RELEASE_PENDING ──transfer.created──► RELEASED
      │                                       │ │                              │ (cool-off window, see Q4)
      │ owner cancels / PI fails              │ │ report expires, no accepted claim
      ▼                                       │ ▼
  CANCELLED                                   │ REFUND_PENDING ──charge.refunded──► REFUNDED
                                              │        ▲
                    owner or finder disputes  ▼        │ admin: refund
                                           DISPUTED ───┘
                                              │ admin: release
                                              └──────────► RELEASE_PENDING
```

- **Funds flow:** "separate charges and transfers". The owner's PaymentIntent settles to the platform balance with `transfer_group = reward.id`. On release we create a `Transfer` to the finder's Express account. I'm not using manual-capture auth holds, because they expire after about 7 days and a lost-pet search can run longer.
- Release requires: the owner accepted exactly one claim, the finder has `payoutsEnabled`, no open dispute, and the cool-off window has passed.
- The expiry job refunds HELD rewards when `report.expiresAt` passes with no accepted claim.
- A Stripe chargeback (`charge.dispute.created`) on the owner's card forces DISPUTED and blocks release.

---

## 3. API endpoint list

Base path: `/v1`. Auth uses a Bearer access token (JWT, 15 min) plus a rotating opaque refresh token.
Errors are `application/problem+json`. The full OpenAPI 3.1 spec is generated from the zod schemas and served at `/v1/openapi.json` (Swagger UI in dev only).

Legend for "Who": **pub** = anonymous, **U** = any signed-in user, **O** = pet owner, **V** = vet with an active grant, **CA** = clinic admin of that clinic, **PA** = platform admin.

### Health & meta

| Method | Path                  | Who | Notes                                                         |
| ------ | --------------------- | --- | ------------------------------------------------------------- |
| GET    | `/healthz`, `/readyz` | pub | Liveness / readiness (readiness checks DB + KMS reachability) |
| GET    | `/v1/openapi.json`    | pub |                                                               |

### auth (Phase 1)

| Method | Path                                            | Who   | Notes                                              |
| ------ | ----------------------------------------------- | ----- | -------------------------------------------------- |
| POST   | `/v1/auth/register`                             | pub   | Email, password, name, phone?, locale, consents[]  |
| POST   | `/v1/auth/login`                                | pub   | Rate-limited, generic error message                |
| POST   | `/v1/auth/refresh`                              | pub   | Rotation. Reusing a token revokes the whole family |
| POST   | `/v1/auth/logout`                               | U     | Revokes the refresh family                         |
| POST   | `/v1/auth/verify-email` / `resend-verification` | pub/U | Email sender stubbed (logs in dev)                 |
| POST   | `/v1/auth/password/forgot`, `/password/reset`   | pub   |                                                    |

### users (Phase 1)

| Method      | Path                                                           | Who                                    |
| ----------- | -------------------------------------------------------------- | -------------------------------------- |
| GET / PATCH | `/v1/me`                                                       | U                                      |
| GET / POST  | `/v1/me/consents`                                              | U                                      |
| POST        | `/v1/me/vet-profile`                                           | U (submits a licence for verification) |
| GET         | `/v1/admin/users`, PATCH `/v1/admin/users/:id` (suspend, role) | PA                                     |
| POST        | `/v1/admin/vets/:userId/verify`                                | PA                                     |

### pets (Phase 1)

| Method               | Path                               | Who            | Notes                                               |
| -------------------- | ---------------------------------- | -------------- | --------------------------------------------------- |
| GET                  | `/v1/pets`                         | O              | My pets                                             |
| POST                 | `/v1/pets`                         | U              |                                                     |
| GET / PATCH / DELETE | `/v1/pets/:petId`                  | O (GET also V) | Soft delete                                         |
| POST                 | `/v1/pets/:petId/photo-upload-url` | O              | Presigned PUT, image types only, ≤5 MB              |
| GET                  | `/v1/pets/lookup?chip=`            | V, PA          | Chip lookup, audited. Returns minimal data (see Q8) |

### clinics (Phase 2)

| Method              | Path                                                           | Who    | Notes                                                               |
| ------------------- | -------------------------------------------------------------- | ------ | ------------------------------------------------------------------- |
| GET                 | `/v1/clinics/near?lat=&lng=&radiusKm=&service=&openNow=&lang=` | pub    | PostGIS `ST_DWithin`, sorted by distance, paginated. Radius ≤ 50 km |
| GET                 | `/v1/clinics?city=&q=`                                         | pub    | Text search                                                         |
| GET                 | `/v1/clinics/:id`                                              | pub    | Includes hours, services, `openNow`                                 |
| GET                 | `/v1/services`                                                 | pub    | Service catalog                                                     |
| POST                | `/v1/clinics`                                                  | PA     | Create (onboarding is admin-driven in the MVP)                      |
| PATCH               | `/v1/clinics/:id`, PUT `/hours`, PUT `/services`               | CA, PA |                                                                     |
| GET / POST / DELETE | `/v1/clinics/:id/staff[/:userId]`                              | CA, PA | Add or remove vets and admins                                       |

### records (Phase 3). Every handler writes an AuditLog entry, including denials

| Method     | Path                                               | Who                       | Notes                                                      |
| ---------- | -------------------------------------------------- | ------------------------- | ---------------------------------------------------------- |
| GET / POST | `/v1/pets/:petId/access-grants`                    | O                         | Grant a clinic access                                      |
| DELETE     | `/v1/pets/:petId/access-grants/:grantId`           | O                         | Revoke                                                     |
| GET        | `/v1/pets/:petId/visits`                           | O, V                      | Decrypted list (paginated)                                 |
| GET        | `/v1/pets/:petId/visits/:visitId`                  | O, V                      |                                                            |
| POST       | `/v1/pets/:petId/visits`                           | V (canWrite)              | Creates visit + vaccinations atomically                    |
| POST       | `/v1/pets/:petId/visits/:visitId/amend`            | V (author or same clinic) | Creates a new version                                      |
| POST       | `/v1/pets/:petId/visits/:visitId/entered-in-error` | V (author)                |                                                            |
| GET        | `/v1/pets/:petId/vaccinations`                     | O, V                      | Includes `nextDueAt`                                       |
| POST       | `/v1/visits/:visitId/attachments`                  | V                         | Returns presigned PUT (SSE-KMS, content-type + size bound) |
| POST       | `/v1/visits/:visitId/attachments/:id/complete`     | V                         | Verifies object size and type, marks READY                 |
| GET        | `/v1/visits/:visitId/attachments/:id/download-url` | O, V                      | Presigned GET, 5 min TTL, audited                          |
| GET        | `/v1/clinics/:id/patients`                         | V, CA                     | Pets with active grants to this clinic                     |
| GET        | `/v1/admin/audit?petId=&actorId=&from=&to=`        | PA                        | Reading the audit log is itself audited                    |

### rewards (Phase 4)

| Method | Path                                          | Who                       | Notes                                                                                                                                      |
| ------ | --------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/v1/lost-reports`                            | O                         | `{ petId, lastSeenAt, lat, lng, description, rewardAgorot?, expiresInDays }` → returns a PaymentIntent `client_secret` if there's a reward |
| GET    | `/v1/lost-reports/near?lat=&lng=&radiusKm=`   | pub                       | Public view: location coarsened, no owner PII                                                                                              |
| GET    | `/v1/lost-reports/:id`                        | pub (redacted) / O (full) |                                                                                                                                            |
| POST   | `/v1/lost-reports/:id/cancel`                 | O                         | Refunds if HELD                                                                                                                            |
| POST   | `/v1/lost-reports/:id/claims`                 | U (not owner)             | Finder submits a claim                                                                                                                     |
| GET    | `/v1/lost-reports/:id/claims`                 | O                         |                                                                                                                                            |
| POST   | `/v1/lost-reports/:id/claims/:claimId/accept` | O                         | Owner confirms the return. Starts release                                                                                                  |
| POST   | `/v1/lost-reports/:id/claims/:claimId/reject` | O                         |                                                                                                                                            |
| POST   | `/v1/rewards/:rewardId/disputes`              | O, finder                 | Freezes the reward                                                                                                                         |
| POST   | `/v1/admin/disputes/:id/resolve`              | PA                        | `{ outcome: release \| refund, note }`                                                                                                     |
| POST   | `/v1/me/payout-account`                       | U                         | Creates or resumes a Stripe Express onboarding link                                                                                        |
| GET    | `/v1/me/payout-account`                       | U                         | Status                                                                                                                                     |
| POST   | `/v1/webhooks/stripe`                         | Stripe                    | Signature-verified, raw body, idempotent through `StripeEvent`                                                                             |

### membership (Phase 5)

| Method       | Path                               | Who | Notes                                                                                                         |
| ------------ | ---------------------------------- | --- | ------------------------------------------------------------------------------------------------------------- |
| GET          | `/v1/membership/plans?species=`    | pub | Includes coverage rules                                                                                       |
| GET          | `/v1/membership/plans/:id`         | pub |                                                                                                               |
| POST         | `/v1/membership/coverage-check`    | U   | `{ planId, petId, serviceCode, amountAgorot }` → _illustrative_ estimate from the rules. Not a claim decision |
| POST         | `/v1/pets/:petId/memberships`      | O   | Enrolment → `InsuranceProvider.requestBinding()` (Null provider returns PENDING)                              |
| GET          | `/v1/pets/:petId/memberships`      | O   |                                                                                                               |
| POST         | `/v1/memberships/:id/cancel`       | O   |                                                                                                               |
| POST / PATCH | `/v1/admin/membership/plans[/:id]` | PA  |                                                                                                               |

`InsuranceProvider` interface (code only, no real implementation):
`getQuote(pet, plan)`, `requestBinding(member, pet, plan)`, `cancelPolicy(ref)`, `getPolicyStatus(ref)`, `submitClaim(ref, claim)`, and a `handleWebhook(payload)` hook. `NullInsuranceProvider` returns `NOT_SUPPORTED` / `PENDING`.

### social (Phase 6, may be stubbed)

| Method       | Path                     | Who                           |
| ------------ | ------------------------ | ----------------------------- |
| GET          | `/v1/feed?cursor=`       | U                             |
| POST         | `/v1/posts`              | U                             |
| GET / DELETE | `/v1/posts/:id`          | U / author, PA                |
| GET / POST   | `/v1/posts/:id/comments` | U                             |
| DELETE       | `/v1/comments/:id`       | author, PA                    |
| POST         | `/v1/posts/:id/report`   | U (moderation queue, minimal) |

### privacy (built in Phase 1, extended in each later phase)

| Method | Path                      | Who | Notes                                                                           |
| ------ | ------------------------- | --- | ------------------------------------------------------------------------------- |
| POST   | `/v1/me/data-export`      | U   | Async. Bundles JSON of all the user's data plus decrypted records of their pets |
| GET    | `/v1/me/data-requests`    | U   | Status. A completed export gives a 15-min signed URL                            |
| POST   | `/v1/me/erasure`          | U   | Re-auth required. 30-day grace period, cancellable                              |
| POST   | `/v1/me/erasure/cancel`   | U   |                                                                                 |
| GET    | `/v1/admin/data-requests` | PA  |                                                                                 |

### growth / Apollo (isolated, behind feature flag `GROWTH_APOLLO_ENABLED`)

| Method      | Path                            | Who |
| ----------- | ------------------------------- | --- |
| POST        | `/internal/growth/leads/enrich` | PA  |
| GET / PATCH | `/internal/growth/leads[/:id]`  | PA  |

---

## 4. Cross-cutting design

- **AuthN:** argon2id passwords. RS256 JWT access tokens (15 min) whose key comes from Secrets Manager. Opaque refresh tokens (30 days) are stored hashed and rotated, and reuse revokes the whole family. Login and register are rate-limited per IP and per email.
- **AuthZ:** a policy function per resource, for example `can(actor, 'visit:read', { pet, clinicId })`. All checks go through one `authorize()` path, so they're unit-testable and audited in one place. A denied request returns 404 when revealing that the resource exists would leak information, and 403 otherwise.
- **Encryption:** a `FieldCipher` service. It generates a DEK per pet with `GenerateDataKey`, wraps it under a dedicated CMK (`alias/petauto-records`), and caches the unwrapped DEK in memory for 5 minutes, bounded with an LRU. Ciphertext format: `v1 | iv | tag | ct`, and the AAD binds `petId:field:recordId` so a ciphertext can't be swapped between rows. Locally I use LocalStack KMS.
- **S3:** a private bucket with Block Public Access, SSE-KMS, and TLS-only bucket policy. Key layout is `records/{petId}/{visitId}/{uuid}` and `pets/{petId}/photo/{uuid}`. Presigned PUT URLs are bound to a content type and size, and presigned GET URLs last 5 min. Exports go to a separate prefix with a 7-day lifecycle rule. Malware scanning is flagged as an open question (Q9).
- **Audit:** written **inside the same DB transaction** as writes. For reads it's written before the data is returned, so if the audit write fails, the request fails. The hash chain is computed per row, and a verification script runs it end to end.
- **Logging:** structured JSON from pino. A `requestId` comes from the header or is generated. The redact list covers passwords, tokens, `*Enc` fields, diagnosis/treatment/notes, phone, and email. Request and response bodies are never logged for `/records` routes.
- **Validation and errors:** zod at every boundary: params, query, body, env, and webhooks. An `AppError` subclass maps to RFC 9457 problem+json with `type`, `title`, `status`, `detail`, and `errors[]`. Titles are localized by `Accept-Language`.
- **i18n / RTL:** localized fields come back as `{ he, en }`. User-generated free text gets a `lang` tag and a `dir` hint (`rtl` / `ltr`) so clients render it correctly. Server messages exist in Hebrew and English. Dates are ISO-8601 UTC, with timezone `Asia/Jerusalem` documented for hours. Currency `ILS` is formatted client-side, but the API returns `amountAgorot` + `currency`.
- **Config/secrets:** all config comes from env, validated by zod at boot. On ECS, secrets are injected from Secrets Manager through the task definition. `STRIPE_SECRET_KEY` must start with `sk_test_` unless `NODE_ENV=production` **and** `ALLOW_LIVE_PAYMENTS=true`, and the app refuses to boot otherwise.
- **Testing:** vitest + supertest. Unit tests cover policies, the reward state machine, coverage calculation, crypto, phone and money helpers. Integration tests hit the real PostGIS from docker-compose, using a schema reset per file. Stripe runs against `stripe-mock` in CI, and an opt-in suite uses real Stripe test mode when the `STRIPE_TEST_KEY` env var is set. KMS and S3 run on LocalStack. Coverage gate: 80% on `modules/*/service` and `policy`.
- **Jobs:** each job is a small idempotent script (`node dist/jobs/x.js`). Locally they run through `npm run job:x`. In AWS they run as an EventBridge Scheduler → ECS RunTask. Rows are claimed with `SELECT … FOR UPDATE SKIP LOCKED`, so runs can overlap safely.

---

## 5. Legal and regulatory flags (I have **not** decided these)

| #      | Flag                                                                                                                                                                                                                                                                                                                                                                                                                | What I'm assuming for the MVP build                                                                                                                                                                                         | Needs                                                                                                                                                                                                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **F1** | **Stripe availability in Israel.** As far as I know, Israel is **not** a supported country for Stripe platform or connected accounts, and Israeli individuals may not be able to onboard as Express accounts to receive ILS payouts. This could block the reward feature as specified.                                                                                                                              | I'll build against Stripe test mode behind a `PaymentsProvider` interface, so the reward state machine doesn't depend on Stripe.                                                                                            | Please confirm the entity setup (e.g. a non-IL Stripe entity?) or pick a local PSP with marketplace/split payouts (e.g. Grow/Meshulam, Cardcom, Tranzila, PayMe). **This is the biggest risk in the scope.** |
| **F2** | **Holding reward funds = escrow / payment services.** Holding money on behalf of a finder may count as a regulated payment service under Israeli law (Payment Services Law, 2023, and the financial-services licensing regime). It's also a Stripe ToS question: platforms can't hold funds indefinitely.                                                                                                           | Max hold of 90 days, then auto-refund. The platform never pays out from its own funds.                                                                                                                                      | Legal opinion on whether we need a licence or must use the PSP's escrow product.                                                                                                                             |
| **F3** | **Erasure vs. veterinary record retention.** Vets may be required to keep clinical records for a period of years. A user's erasure request may conflict with that. HIPAA doesn't legally apply to animal data. The owner's personal data is covered by the Israeli Privacy Protection Law (including Amendment 13, in force since Aug 2025) and the 2017 Data Security Regulations, plus GDPR for any EU residents. | On erasure: owner PII is deleted or anonymized. Pet medical records are **kept** but unlinked from the owner, unless you choose crypto-shredding (delete the DEK). Both paths are implemented, and a config flag picks one. | A retention period and a decision on which path we use. Also: register the database / appoint a DPO if required under Amendment 13.                                                                          |
| **F4** | **"Kupat Holim" positioning and insurance.** Selling or bundling pet insurance requires a licensed insurer, and PetAuto may need an insurance agent licence (Supervision of Financial Services (Insurance) Law, 1981; Capital Market, Insurance and Savings Authority). A "membership" whose rules reimburse costs may itself be treated as insurance.                                                              | The `coverage-check` endpoint is labelled illustrative, and there's no money movement. Paid membership billing is **not** built (see Q5).                                                                                   | A licensed partner, plus a legal review of membership marketing copy.                                                                                                                                        |
| **F5** | **Lost property law.** Israel's Return of Lost Property Law (1973) gives the finder duties (e.g. notifying police) and may give them rights to compensation. Reward payouts may also be taxable income for the finder.                                                                                                                                                                                              | Rewards are voluntary, owner-defined amounts. The ToS needs to cover this.                                                                                                                                                  | Legal review of the reward ToS. Tax reporting obligations, if any.                                                                                                                                           |
| **F6** | **Vet licensing verification.** Only licensed vets should be able to write medical records.                                                                                                                                                                                                                                                                                                                         | A platform admin verifies licences manually. No registry integration.                                                                                                                                                       | Is there a queryable Veterinary Services registry?                                                                                                                                                           |
| **F7** | **Apollo enrichment and outreach.** Enriching clinic contacts processes personal data of vets and clinic staff. Israel's anti-spam rules (Communications Law §30A) restrict unsolicited commercial email and SMS.                                                                                                                                                                                                   | Leads are stored with an `OPTED_OUT` status, and there's no automated sending.                                                                                                                                              | A lawful basis and an outreach policy.                                                                                                                                                                       |
| **F8** | **Data residency.** The Israeli Privacy Protection Authority regulates transfers abroad.                                                                                                                                                                                                                                                                                                                            | AWS `il-central-1` (Tel Aviv) for the DB, S3 and KMS.                                                                                                                                                                       | Confirm the region.                                                                                                                                                                                          |
| **F9** | **Rabies vaccination reporting.** In Israel, rabies vaccination and dog licensing are tied to municipal and Veterinary Services registration.                                                                                                                                                                                                                                                                       | We record rabies vaccination but don't report it anywhere.                                                                                                                                                                  | Is integration expected, or explicitly out of scope?                                                                                                                                                         |

---

## 6. Open questions for you

1. **Q1. Vet access model.** I've proposed owner-granted, clinic-scoped grants. Do we also need **emergency access** (break-glass, heavily audited) when an unconscious pet arrives without its owner? And should a vet see records written by **other** clinics, or only their own clinic's records?
2. **Q2. Co-owners.** One owner per pet in the MVP, or a `PetOwner` join table now (families, foster)?
3. **Q3. Auth.** Email + password only, or should phone OTP (SMS) be the primary login? Phone OTP is common in Israeli consumer apps but needs an SMS provider.
4. **Q4. Reward release.** Release immediately on owner confirmation, or after a cool-off window (I'd suggest 48h) during which either party can dispute? Who pays the Stripe fee on a refund (the platform eats it, or it's deducted)? Is there a platform fee on rewards?
5. **Q5. Membership billing.** Data-only for the MVP (my default), or should I add Stripe Subscriptions for perks-only plans?
6. **Q6. Reward default expiry.** I've proposed 30 days, extendable up to 90.
7. **Q7. Arabic.** Hebrew and English only, or should Arabic be planned for? That would push me toward JSONB localized maps instead of paired columns.
8. **Q8. Chip lookup.** If a vet or finder scans a chip, what should they see? I propose the pet name, species, and a "contact owner" relay that never exposes the owner's phone directly.
9. **Q9. Attachment scanning.** Do we add GuardDuty Malware Protection for S3 in the MVP, or later?
10. **Q10. Prisma version.** The npm `latest` tag currently points to an 8.0 **release candidate**. I plan to pin **7.10.0**, the most recent stable release.

---

## 7. Phase plan

| Phase | Scope                                                                                        | Exit criteria                                                                                              |
| ----- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1     | Scaffold (compose, config, logger, errors, OpenAPI, CI), auth, users, pets, privacy skeleton | Integration tests for each endpoint, OpenAPI renders                                                       |
| 2     | Clinics, PostGIS near-me, seed (Jerusalem / Tel Aviv / Haifa)                                | Radius query tests with known distances                                                                    |
| 3     | Records, grants, encryption, attachments, audit                                              | Tests prove that every read and write is audited, denials are audited, and ciphertext is at rest in the DB |
| 4     | Lost reports, rewards, Stripe Connect, webhooks, jobs                                        | State-machine unit tests, plus webhook replay and idempotency tests                                        |
| 5     | Membership plans, coverage rules, InsuranceProvider interface                                | Coverage calculation unit tests                                                                            |
| 6     | Social feed (minimal)                                                                        | Basic CRUD tests                                                                                           |

AWS infrastructure (ECS Fargate, RDS, KMS, S3, Secrets Manager as IaC) isn't in any phase above. Tell me if you want it as a Phase 7 (Terraform or CDK?) or built alongside the phases.
