# Phase 6 summary: social feed and Apollo growth module

Status: **built**. All 269 tests in the suite pass.

## Social (`src/modules/social`)

- **Feed** (newest first, paged), **posts** (up to 2,000 characters, optionally tagging one of your own pets) and **comments** (up to 1,000 characters, oldest first).
- **Text direction is detected from the content** using the first strongly directional letter, so Hebrew, Arabic and English posts each carry the right `dir`. Authors are shown as "first name + last initial".
- **Abuse controls**:
  - posting and commenting require a verified e-mail;
  - per-IP rate limits;
  - one report per user per item;
  - **3 distinct reports hide the item until a moderator reviews it**;
  - an admin moderation queue to hide (confirm) or dismiss (restore).
- Authors and admins can delete; deleted text is **scrubbed**, not just flagged.
- **Privacy**: exports include posts and comments, and erasure removes them.
- **Stubbed**: images in posts (they would reuse the signed-upload pattern from pet photos), likes, follows, and notifications for comments.

## Growth / Apollo (`src/integrations/apollo`)

- **Isolated by construction**: the integration imports no core module, and no core code imports it. ESLint enforces both directions; only the composition root (`app.ts`) wires it in.
- It's **mounted only when `GROWTH_APOLLO_ENABLED=true`**, which also requires `APOLLO_API_KEY`. It's admin-only, under `/internal/growth`.
- **Company-level enrichment only** (`organizations/enrich`). No people or contact endpoints are called and no personal data is stored (flag F7). **Opt-outs are final**: an opted-out lead can't be enriched or contacted again.
- Upstream failures map to `502 upstream_unavailable`. The API key never appears in errors or logs.
- **Not built**: automated outreach (deliberately, because of the anti-spam law in F7) and bulk import.

## Cross-cutting change

- All per-IP rate limits now go through `lib/rate-limit.ts`, scaled by `RATE_LIMIT_MULTIPLIER` (1 in production, raised in tests).
