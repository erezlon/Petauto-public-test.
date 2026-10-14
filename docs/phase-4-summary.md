# Phase 4 summary: lost-pet rewards

Status: **built, in Stripe test mode only**. All 229 tests in the suite pass.

## Decisions (you asked me to take the recommended option on each)

| Topic                       | Decision                                                                                                                                                                                                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payments provider (flag F1) | A pluggable `PaymentsProvider` with two implementations: **Stripe Connect** (separate charges and transfers, test keys only) and a **fake** provider for tests and local development. A local Israeli payment provider can replace Stripe behind the same interface.         |
| Holding funds (flag F2)     | The owner pays the **platform**, which holds the funds. The money is released to the finder or refunded to the owner. **Nothing is held for more than 90 days**, since reports expire after 30 days by default and 90 at most. The platform never pays out of its own money. |
| Cool-off                    | **48 hours** after the owner accepts a claim, before the money is released. Either side can dispute during that window. Refunds also wait 48 hours if anyone had claimed to have found the pet, so a finder whose owner "forgot" can object.                                 |
| Fees                        | **No platform fee.** On refunds, the **platform absorbs Stripe's fee** and the owner gets everything back.                                                                                                                                                                   |
| Reward limits               | **₪50 to ₪10,000**, enforced by the database. Offering or claiming a reward **requires a verified e-mail**.                                                                                                                                                                  |
| Location privacy            | The public sees the last-seen point **snapped to a ~300 m grid**. Distances are measured from that snapped point and **rounded to 100 m**, so the exact spot can't be triangulated by searching from many points.                                                            |
| Finder payouts              | A **Stripe-hosted onboarding** flow. Identity checks (KYC) are Stripe's job. The connected account can only **receive transfers**, and the platform bears fees and losses.                                                                                                   |

## What was built

- **State machine** (`rewards/state.ts`): every reward status change goes through one table-tested function. An illegal move, such as releasing a refunded reward, throws.
  - Each move is a **conditional update on the current status**, so two concurrent actors can't both win (tested).
  - Each move is appended to a **`RewardEvent` ledger**, which a database trigger keeps append-only.
- **Money operations** (`rewards/money.ts`):
  - Refunds and transfers use **idempotency keys** (`reward:{id}:refund` and `reward:{id}:transfer`), so a retry after a crash never pays twice (tested with an injected provider failure).
  - A **database CHECK** makes "transferred" and "refunded" mutually exclusive.
- **Webhooks** (`POST /v1/webhooks/payments`):
  - The raw body is **signature-verified**. The Stripe adapter is tested with Stripe's own offline signing helper.
  - Processing is **idempotent per event id** (a replay returns `duplicate`). A failure returns non-2xx, so the provider retries.
  - Handled events: payment succeeded or failed, refund completed, **chargeback** (freezes the reward and logs a dispute opened by the provider), and payout account updated.
- **Reports and claims**:
  - One open report per pet.
  - Public "near me" search and public report view.
  - Owner views with exact location.
  - Finder claims (optional phone, shared with the owner only), accept, reject, withdraw, and "my claims".
- **Disputes**: the owner or any claimant can open one. An admin resolves it by **releasing to a chosen claim** (paid immediately) or **refunding**.
- **Job** (`npm run job:rewards`): expires reports, then runs due refunds, then due releases. It's idempotent, so overlapping runs are safe.
- **Notifications**: claim received, claim accepted, released, refunded, disputed.
- **Privacy**:
  - Erasing an account closes its open reports, and held rewards are refunded.
  - Erasing a finder scrubs the text of their claims.
  - Exports include reports and claims.
  - Deleting a pet closes its report.

## Bugs the tests caught

1. **Money could get stuck.** If the owner cancelled while their card payment was still in flight and the payment then succeeded, the reward stayed `CANCELLED` with the money held and no path out. Two fixes:
   - closing a report now **cancels the pending payment** at the provider;
   - a payment that still lands moves `CANCELLED → REFUND_PENDING` (`LATE_PAYMENT`) and is **refunded automatically**.
2. **Unique violations in raw SQL** were reported by Prisma as `P2010`, not `P2002`, so a duplicate open report returned 500. Detection now works from the driver error itself.

## Still open, or needing a decision outside engineering

- **F1 (Stripe in Israel)** and **F2 (licensing to hold funds)** remain the go-live blockers. Live keys are refused unless `ALLOW_LIVE_PAYMENTS=true`.
- **F5**: the reward terms of service, and tax reporting on rewards paid to finders.
- A **payment client secret is only returned when the report is created**. If the app loses it, the owner cancels and re-creates the report.
- **Unclaimed releases**: if a finder never finishes payout onboarding, the reward waits in `RELEASE_PENDING` indefinitely. Recommendation: a policy such as a refund after 60 days with notice to both sides.
