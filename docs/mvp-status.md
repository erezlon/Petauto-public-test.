# PetAuto MVP: status, decisions and go-live checklist

All six scope items are built, plus owner chat, groups, a pet shop, an AI assistant, trainers and a care log. **306 tests** (one needs Redis) (unit and integration against Postgres 16 + PostGIS 3.4). The OpenAPI 3.1 spec covers every endpoint and is generated from the same schemas that validate requests. Per-phase details are in `phase-1-summary.md` through `phase-6-summary.md`.

## What exists

| Scope item                  | Status                               | Notes                                                                                                             |
| --------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 1. Accounts and pets        | Built                                | E-mail and password auth, roles, pets (any number per owner, or held by a verified organization)                  |
| 2. Vet directory            | Built                                | PostGIS radius search; Israeli-time "open now" including holidays; Hebrew, English and Arabic                     |
| 3. Medical records          | Built                                | Per-pet KMS envelope encryption; owner grants; emergency access; append-only records and audit log (hash-chained) |
| 4. Lost-pet rewards         | Built, **test mode only**            | Held funds, 48h cool-off, disputes, refunds, expiry; Stripe Connect behind a swappable provider                   |
| 5. Membership and insurance | Built, **no billing, no insurer**    | Plans, coverage rules, multi-pet pricing, sponsorship of homeless pets, insurer interface                         |
| 6. Social                   | Built (minimal)                      | Feed, comments, reporting and moderation                                                                          |
| Owner chat and groups       | Built                                | One-to-one messages; community groups and one chat per dog park (by distance)                                     |
| Pet shop                    | Built, **test payments only**        | Products by pet and category, cart, orders with shipping and VAT, stock reserved on order                         |
| AI pet assistant            | Built, **needs `ANTHROPIC_API_KEY`** | Opt-in; "things to know" from breed, lifestyle and record, plus a chat; encrypted and audited                     |
| Trainers and care log       | Built                                | Trainer directory by distance; home weight log; recurring care reminders                                          |
| Apollo (isolated)           | Built, off by default                | Company enrichment only                                                                                           |
| Privacy (cross-cutting)     | Built                                | Export and erasure cover every module                                                                             |

## Decision log

Your decisions:

- email and password login;
- one owner per pet, any number of pets per owner;
- Hebrew, English and Arabic;
- Prisma 7.10;
- only verified organizations list homeless pets;
- a sponsorship buys the pet a membership.

Decisions I made under "do what you think is best" and "recommended options". Each is documented where it's built and can be reversed:

- **Records access**: the owner sees everything; a vet sees the full history only with an owner grant, otherwise only their own clinic's records; platform admins see no medical content. (Phase 3, D1)
- **Emergency access**: verified vets only, 24h, owner notified and able to revoke, per-pet opt-out, 10 per vet per day, admin review. (Phase 3 addendum)
- **Erasure and records**: `retain` by default, `shred` behind a config flag. (D5; **needs a lawyer**)
- **Rewards**:
  - 48h cool-off on both releases and refunds when anyone has claimed;
  - **no platform fee**, and the platform absorbs Stripe's fee on refunds;
  - rewards between ₪50 and ₪10,000;
  - reports expire after 30 days by default, 90 at most;
  - the public sees a ~300 m grid location.
- **Sponsorship and pricing**:
  - one sponsor per pet;
  - 10% off the 2nd membership and 15% off the 3rd and beyond, counting owned and sponsored memberships;
  - the price is fixed at enrollment;
  - on adoption, the sponsored membership runs out without renewing.
- **Directory**: no geocoder in the MVP; holiday hours are entered by clinics; clinic admins may edit their clinic's name and location.
- **Social**: verified e-mail to post; auto-hide after 3 reports.
- **Apollo**: company data only; no automated outreach.
- **Free test deployment**: Render + Neon free plans with `DEMO_MODE` (stand-ins for KMS, SES and Stripe; test data only). Without S3, files live in a Postgres table behind HMAC-signed, expiring links (`/v1/blobs`). The production path stays AWS; see [free-test-deploy.md](free-test-deploy.md).
- **Owner chat**:
  - private one-to-one conversations, one per pair of users;
  - a chat can start from a post author or from an open lost-pet report, without revealing the owner beforehand;
  - sending requires a verified e-mail; either side can block;
  - messages are plain text (not medical data), included in data export, and scrubbed on erasure;
  - no push notifications: clients poll.
- **Android app**: `mobile/` (Capacitor + React), see [mobile-app.md](mobile-app.md).

## Regulatory flags: what is still open

| #   | Flag                                                         | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Stripe availability in Israel (platform and recipients)      | **Open: go-live blocker for rewards.** Provider is swappable; live keys refused without `ALLOW_LIVE_PAYMENTS`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| F2  | Holding reward funds may need a payment-services licence     | **Open: legal opinion needed.** Funds are held at most 90 days.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| F3  | Erasure vs. veterinary record retention                      | **Open.** `ERASURE_RECORDS_MODE` default `retain`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| F4  | Insurance licensing / "membership" as insurance              | **Open.** No underwriting, claims or billing; coverage estimates are labelled illustrative.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| F5  | Lost property law, reward terms of service, tax on rewards   | **Open.** Terms of service needed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| F6  | Vet licence verification                                     | Manual admin review. Is a registry available?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| F7  | Apollo enrichment and anti-spam law                          | Mitigated: company data only, no outreach automation, opt-outs final.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| F8  | Data residency                                               | Designed for `il-central-1`; infrastructure not built.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| F9  | Rabies reporting to authorities                              | Recorded, not reported.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| F10 | Private messages: moderation and retention                   | Users can block, but messages can't be reported to moderators yet; retention period undecided (kept until erasure).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| F11 | Pet shop: consumer protection, VAT invoices, returns         | **Open.** Prices include 18% VAT; no tax invoice, cancellation policy (14-day right) or courier yet. Payments are test-only. Erasure keeps order amounts but removes the address; retention period undecided.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| F12 | AI assistant: medical data sent to a third party (Anthropic) | **Open: legal review.** Separate opt-in consent (`AI_ASSISTANT`), withdrawable; each use audited as an export. Needs a DPA and a cross-border transfer basis; answers are labelled "not a diagnosis". API usage costs money per message (capped by `AI_DAILY_MESSAGES_PER_USER`).                                                                                                                                                                                                                                                                                                                                                                                                                               |
| F13 | Machine-translated languages and worldwide use               | **Open.** 117 of the 120 languages are machine translations, not reviewed by native speakers; medical and consent text in them needs review before real users rely on it. Four labels are still joined to a name or number in code (`addPhotoOf`, `fromPets`, `deductible`, `waitingDays`) and read awkwardly in some word orders; they should become `{placeholder}` templates. Clinics, phones and users can now be outside Israel, which brings in other countries' privacy, veterinary and consumer laws; payments stay in ILS and the shop ships within Israel only. City data: GeoNames (CC BY 4.0, attribution shown in the app); exchange rates: ECB reference rates via frankfurter.dev, display only. |
| New | Section 46 tax receipts for donations                        | Avoided: a sponsorship is a membership purchase, not a donation (Q-S2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## Go-live checklist (engineering)

Done in the production-readiness pass:

- [x] **Infrastructure as code** (`infra/terraform`, see [deploy.md](deploy.md)): validated, and the Checkov scan is clean. **Not yet applied to an AWS account.**
- [x] **Docker image and compose stack built and run for real.** This found and fixed:
  - presigned S3 uploads that would have failed on real S3;
  - attachment downloads that lost their file names;
  - a Docker build that failed without a database URL.
- [x] **Shared rate-limit store** (Redis/Valkey), failing open, backed by WAF rate rules.
- [x] **SES** mailer with Hebrew, English and Arabic templates; erasure and export e-mails are now sent.
- [x] **Malware scanning**: GuardDuty plus a bucket policy that blocks downloading unscanned or infected files.
- [x] **Least-privilege database role** (`infra/sql/app-role.sql`), applied by the migration task and checked in CI.
- [x] **Audit chain anchoring** to write-once S3 (Object Lock), plus a daily verification job.
- [x] **Abandoned-upload cleanup** job.
- [x] **Unclaimed-reward policy**: one reminder, then a refund after 60 days.
- [x] **CI** gained Redis, a Docker build, Terraform fmt/validate and Checkov. Still **never run on GitHub**: it runs when a pull request is opened.

Still open:

- [ ] The first `terraform apply` into a real account (staging first).
- [ ] Billing for memberships (after F1/F4) and a real `InsuranceProvider`.
- [ ] Hebrew ICU collation for the production database (see deploy.md).
