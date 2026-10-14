# Phase 5 summary: membership, organizations and sponsorship

Status: **built**. All 250 tests in the suite pass.

## Decisions (recommended options, as you asked)

| Topic                          | Decision                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q-S1: who lists homeless pets  | **Verified organizations only** (your decision). Anyone with a verified e-mail can apply. A platform admin verifies, rejects or suspends. Amutot must give a valid amuta number (9 digits starting with 58).                                                                                                                                                                   |
| Q-S2: what a sponsorship is    | **A sponsorship buys the pet a membership** (your decision). The sponsor is the payer and the organization keeps custody.                                                                                                                                                                                                                                                      |
| Q-S3: sponsors per pet         | **One active sponsor per pet**, enforced by a database index.                                                                                                                                                                                                                                                                                                                  |
| Q-S4: multi-pet discount       | **2nd membership −10%, 3rd and beyond −15%**, stored as **data** (`PricingRule`, editable by admins, optionally per plan). It counts **every live membership the payer pays for, owned and sponsored**, so sponsoring rewards owners and vice versa. **The price is fixed at enrollment.** Concurrent enrollments by the same payer are serialized so the count stays correct. |
| Q-S5: what happens on adoption | Custody moves to the adopter, and **clinic access is revoked** (the new owner decides who sees the records). The sponsorship becomes `ADOPTED`. Its membership **runs to the end of the paid period without renewing**, or is cancelled if it was never activated.                                                                                                             |
| Q5: billing                    | **Not built**, pending F1 (Stripe in Israel) and F4 (insurance licensing). Memberships are created `PENDING`, and an **admin can activate one** for a pilot. A daily job lapses memberships when their period ends.                                                                                                                                                            |
| F4: insurance                  | Plans hold **coverage rules as data**. `POST /v1/membership/coverage-check` gives an **illustrative estimate** that carries an explicit disclaimer. Binding, policy administration and claims sit behind an **`InsuranceProvider`** interface; the default "null" provider never binds and refuses claims. **PetAuto never underwrites or pays claims.**                       |

## What was built

- **Pet custody**: each pet has **exactly one owner or one organization**, enforced by a database CHECK. Every "may manage this pet" check now goes through one custody-aware policy, which covers profile edits, record sharing, the access log, lost reports and membership.
  - Staff of a verified organization act as the owner.
  - Suspending an organization **removes its staff's custody rights** and takes its pets off the sponsorship listing.
- **Organizations**: apply, admin review, staff management (an organization keeps at least one admin), register pets in care, list them, adopt out.
- **Membership**:
  - plans with coverage rules (a public list, filterable by species);
  - quotes for several pets showing the per-pet discount;
  - an eligibility check (species, maximum entry age with exact month counting, plan open);
  - enrollment, cancellation (pending memberships end now; active ones stop renewing);
  - "memberships I pay for".
  - Admin endpoints: create and update plans, set discount rules, activate a membership for a pilot.
- **Sponsorship**: a public list of pets waiting for a sponsor (verified organizations only, not yet sponsored), sponsor, my sponsorships, and stop sponsoring. The organization's admins are notified when a pet is sponsored.
- **Medical records for shelter pets**: organization staff grant clinics access exactly as owners do. Visit and emergency notifications go to the organization's admins.
- **Privacy**:
  - exports include memberships, sponsorships and organization roles;
  - erasing a user ends their sponsorships, stops the memberships they pay for, and removes their organization roles.
- **Seed**: Basic (₪49) and Plus (₪99, partner-backed) demo plans, the discount rules, and a verified demo shelter with two pets to sponsor. All demo data is fictional and **not an insurance offer**.

## Pure logic, unit-tested

`membership/pricing.ts`:

- discount selection (a plan-specific rule beats a global one at the same position);
- rounding to whole agorot;
- eligibility at the exact age boundary;
- coverage maths: deductible, then percentage, then annual cap and waiting period.

## Still open

- **F1, F4**: billing and a licensed insurance partner. Both are needed before memberships can go live.
- **Adoption consent**: the organization hands the pet over directly to a registered user. Recommendation: add an adopter "accept" step once there's a front end.
- Annual-cap usage is assumed to be zero in estimates until the partner reports claims back.
