# Phase 1 summary: accounts, pets, privacy skeleton

Status: **ready for review**. All 90 tests pass (35 unit, 55 integration) against real Postgres 16, with 93% statement coverage.

## What was built

**Scaffold**

- Express 5 + TypeScript 6 (ESM, strict). Prisma 7.10 with the `pg` driver adapter.
- Every setting comes from the environment and is checked with zod when the app starts. In production the app refuses to start without JWT keys. Errors name the bad variable but never print its value.
- Logs are structured JSON (pino). Each request gets an id, which is echoed in the `X-Request-Id` header. Request and response bodies are never logged, and URLs are logged without query strings. A redaction list covers tokens, passwords, e-mail, phone and medical fields.
- All errors use RFC 9457 `application/problem+json`. The `title` is localized in **Hebrew, English and Arabic** based on `Accept-Language`. Every response carries `Content-Language` and `X-Text-Direction: rtl|ltr` headers.
- **OpenAPI 3.1 is generated, never written by hand.** Endpoints are declared through `ApiRouter.route()`. That one declaration validates the request, filters the response through its schema (unknown fields are dropped, so a field like `passwordHash` can't leak), and registers the endpoint in the spec. The spec is served at `/v1/openapi.json`, with Swagger UI at `/docs` outside production. It's also committed as `openapi/openapi.json`, so API changes show up in diffs, and CI fails if the committed copy is stale.
- Other pieces:
  - Dockerfile: multi-stage build, distroless image, runs as non-root.
  - docker-compose: PostGIS plus LocalStack S3 and KMS, with a private bucket that uses KMS encryption by default.
  - GitHub Actions: format, lint, typecheck, OpenAPI freshness, tests with coverage, migration drift check, build, and a check that the built server boots.
  - A dev seed that refuses to run in production.

**Auth** (`/v1/auth/*`)

- Passwords are hashed with argon2id using OWASP's recommended parameters. Passwords must be 10–128 characters.
- Access tokens are RS256 JWTs that last 15 minutes. **The user is reloaded on every request**, so suspending or erasing an account takes effect immediately.
- Refresh tokens are opaque, stored only as hashes, and work once. Reusing one revokes every token from the same login.
- E-mail verification and password reset tokens are single-use. Each new token cancels the previous one, and a password reset signs the user out everywhere.
- The "forgot password" endpoint always returns 202, so it can't be used to discover accounts. Login returns the same 401 for an unknown e-mail and a wrong password, and does a dummy hash so timing doesn't give it away either.
- Credential endpoints are rate-limited per IP.

**Users** (`/v1/me*`, `/v1/admin/*`)

- Profile reading and editing, with Israeli phone numbers validated and stored in E.164.
- An append-only consent ledger. Terms and Privacy Policy consent can only be withdrawn by deleting the account.
- Vet applications, with manual licence review by an admin.
- Admin user search, suspension (which ends the user's sessions) and role changes. Admins can't change their own status or role.

**Pets** (`/v1/pets*`)

- Create, read, update and delete, with **no cap on pets per owner**.
- Microchip numbers are validated against ISO 11784 (15 digits) and must be unique. Dates of birth have an "estimated" flag.
- Deleting a pet is a soft delete that frees its microchip number.
- Photos upload straight to S3 through a signed `PUT` URL. The URL signs **both the content type and the exact size**, and the server checks the uploaded object before attaching it. Photos are only ever served through 5-minute signed URLs.
- Another owner's pet returns 404, not 403, so pet ids can't be probed.

**Privacy** (`/v1/me/data-export`, `/v1/me/erasure*`, `/v1/admin/data-requests`)

- **Export**: a JSON bundle with a versioned format, stored in S3 and offered through a 15-minute signed URL.
- **Erasure**: requires the password again and runs after a 30-day grace period during which it can be cancelled. When it runs, it removes the person's personal data and leaves an `ERASED` placeholder row so database references still resolve. All credentials stop working, and the e-mail can be used to register again.
- A job (`npm run job:privacy`) processes due requests. Several copies can run at once without picking up the same request.

## What is stubbed or deferred

| Item                            | Status                                                                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-mail sending                  | The `Mailer` interface exists, but the only implementation writes to the log. **Which provider? (SES in `il-central-1`?)**                                                                                       |
| Rate-limit store                | In-memory, so limits are per ECS task. Running more than one task needs a shared store (ElastiCache).                                                                                                            |
| Chip lookup, vet access to pets | Moved to Phase 3. Both need clinic access grants and the audit log.                                                                                                                                              |
| KMS field encryption            | Phase 3. Phase 1 stores no medical data.                                                                                                                                                                         |
| Module-boundary lint            | A simple `no-restricted-imports` rule instead of `eslint-plugin-boundaries`. That's enough for now.                                                                                                              |
| Stuck privacy requests          | If the job crashes mid-request, the request stays `PROCESSING`. A sweep to retry these is not built yet.                                                                                                         |
| Docker                          | The Dockerfile and compose file have **not** been built or run: no Docker daemon was available in my environment. Tests ran against a local Postgres 16 instead. The first CI run will be their first real test. |

## Deviations from the Phase 0 proposal

- **Localized text**: JSONB `{ he, en?, ar? }` instead of paired columns, because you chose to support Arabic.
- **Module layout**: `routes.ts`, `service.ts`, `schemas.ts` and `policy.ts`, with no separate controller or repository files. With `ApiRouter`, a controller would just pass data through, and Prisma already plays the repository role. I'll add a repository layer where the raw SQL gets heavier (PostGIS in Phase 2).
- **Email column**: a lowercase-only CHECK constraint instead of the `citext` extension. It does the same job with one fewer extension.
- **Vet review endpoint**: `POST /v1/admin/vets/:userId/verify` became `.../review` with `{decision: VERIFIED|REJECTED}`, plus a new `GET /v1/admin/vets` to list applications.
- **Photo upload**: `/photo-upload-url` became `/photo/upload-url`, plus `PUT /photo` (attach after upload) and `DELETE /photo`.
- **`exactOptionalPropertyTypes`** is off. It fights zod's output types everywhere. All other strict flags are on.

## Things I found worth knowing

- **Prisma 7**:
  - npm's `latest` tag points to an 8.0 release candidate, which is why 7.10 is pinned.
  - The generated client imports `.ts` files unless `importFileExtension = "js"` is set. The tests passed anyway, and only booting the compiled server exposed it. CI now checks that.
  - Unique-constraint errors report the index name (`Pet_microchipNumber_key`), not the field. One table in the error handler maps index names to error codes.
- **Phone validation**: libphonenumber's `max` metadata rejects valid-looking numbers such as 050-1xx because it checks which ranges carriers have been allocated. I use the default metadata, which checks length and prefix only.
- **TypeScript**: npm's `latest` is now 7.x (the Go port), but typescript-eslint supports only up to 6.0. I pinned 6.0.3.
- **Register reveals existing e-mails**: registering returns `409 email_taken`, which tells a caller that an address has an account. This is rate-limited. The fully enumeration-safe alternative is to always return 202 and send an e-mail instead, at a usability cost. **Is the current trade-off acceptable?**

---

## New request: sponsoring homeless pets, and how it fits membership pricing

Nothing for this is built yet. Here is my proposal. **Please confirm or correct it before I build it.**

### How I read your requirements

1. A pet with no home (in a shelter, or a street animal cared for by an organization) can be listed, and users can sponsor it.
2. "Works with the pricing of the membership" means two things:
   - **(a)** An owner with several pets pays a per-pet membership price, possibly with a multi-pet discount.
   - **(b)** A sponsorship pays for a homeless pet's membership plan. The sponsor is the payer, not the owner.

### Proposed model

```
Organization (shelter / amuta)      -- verified by a platform admin; staff via OrganizationStaff
Pet.ownerId    → nullable
Pet.custodianOrgId → nullable        -- CHECK: exactly one of ownerId / custodianOrgId is set
Pet.listedForSponsorship Boolean

Membership
  petId, planId
  payerUserId      -- who pays (the owner, or a sponsor)
  sponsorshipId?   -- set when the membership is funded by a sponsorship

Sponsorship
  sponsorUserId, petId, planId, status (ACTIVE / ENDED / ADOPTED)
  -- one active sponsorship per pet in the MVP? (Q-S3)

MembershipPlan pricing (Phase 5)
  priceAgorot           -- per pet, per interval
  PricingRule[]         -- e.g. MULTI_PET: 2nd pet -10%, 3rd+ -15%  (data, not code)
  quote(payer, pets[], plan) → line items per pet + discounts, in ILS (agorot)
```

- **Multi-pet pricing** is calculated per payer. A sponsored pet would count toward the sponsor's multi-pet discount only if you say so (Q-S4).
- When a sponsored pet is **adopted**, custody moves to the new owner. The sponsorship ends, and the membership either moves to the adopter or ends (Q-S5).
- Pet authorization stays in one function (`assertCanManagePet`). Phase 1 was written so that adding organization custody changes that one policy, not every handler.

### Where it fits in the phases

The data model goes in with **Phase 5 (membership)**, because sponsorship is a way of paying for a membership. It reuses the Stripe work from Phase 4. I'd extend Phase 5 rather than add a new phase.

### Regulatory flags (I have not decided these)

- **F10. Donations versus purchases.** If the sponsor's money goes to a shelter, the sponsor will expect a tax receipt. In Israel that's a Section 46 receipt, which only an amuta (registered non-profit) with Section 46 approval can issue. The platform can't issue one. So money either flows to the organization (Stripe Connect to the amuta, which raises the same Stripe-in-Israel question as F1) or the "sponsorship" is legally a purchase of a membership for a third party, not a donation. That choice changes the payment flow.
- **F11. Insurance on an animal you don't own.** If a membership includes insurance coverage (F4), insuring an animal owned by an organization, and paid for by a stranger, needs the insurance partner's agreement (insurable interest, who files claims).
- **F12. Public listings of animals at an organization.** If listings show where the animals are kept, that may reveal the organization's address and its volunteers' details. We'd show only what the organization chooses to publish.

### Questions

- **Q-S1.** Who can list a homeless pet: only verified organizations (my default), or any user, for example someone feeding a street cat?
- **Q-S2.** Is a sponsorship a donation to the organization, or does it buy a membership plan for the pet (my reading of "pricing of the membership")? Or both?
- **Q-S3.** One sponsor per pet, or several sponsors sharing the cost?
- **Q-S4.** Multi-pet discount: what are the rules? Does a sponsored pet count toward the sponsor's discount?
- **Q-S5.** On adoption, does the sponsored membership move to the adopter?

---

## Other open questions

1. Which e-mail provider? (SES in `il-central-1` would keep data in the same region.)
2. Is `409 email_taken` on registration acceptable? (See above.)
3. Should accounts waiting for erasure be read-only? Right now they work normally until the grace period ends.
4. Is a 30-day erasure grace period right? (Medical-record retention, flag F3, is still open for Phase 3.)

## How to run

```bash
cp .env.example .env            # set SEED_ADMIN_PASSWORD
docker compose up -d db localstack
npm ci && npm run db:deploy && npm run db:seed
npm run dev                     # http://localhost:3000/docs
npm test                        # unit + integration (needs the db service)
npm run job:privacy             # process due exports and erasures
```
