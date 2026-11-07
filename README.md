# PetAuto API

Israeli veterinary health network. This repo is the MVP backend.

- **Start here:** [docs/mvp-status.md](docs/mvp-status.md) (what's built, every decision, open regulatory flags, go-live checklist)
- **Free test deployment:** [docs/free-test-deploy.md](docs/free-test-deploy.md) (public test API on Render + Neon free plans, no AWS)
- **Android test app:** [docs/mobile-app.md](docs/mobile-app.md) (pet-owner app in `mobile/`; CI builds the APK)
- **Muse, the writing app:** [docs/muse-app.md](docs/muse-app.md) (a separate Android app in `writer-android/`: poems and other text with AI help and a learning autocorrect; CI builds the APK)
- Design: [docs/phase-0-proposal.md](docs/phase-0-proposal.md)
- Phase summaries: [phase 1](docs/phase-1-summary.md), [phase 2](docs/phase-2-summary.md), [phase 3](docs/phase-3-summary.md), [phase 4](docs/phase-4-summary.md), [phase 5](docs/phase-5-summary.md), [phase 6](docs/phase-6-summary.md)
- API: [openapi/openapi.json](openapi/openapi.json), served at `/v1/openapi.json`, with Swagger UI at `/docs` in development

## Quick start

```bash
cp .env.example .env            # set SEED_ADMIN_PASSWORD
docker compose up -d db localstack
npm ci
npm run db:deploy && npm run db:seed
npm run dev
```

| Command                                       | What it does                                            |
| --------------------------------------------- | ------------------------------------------------------- |
| `npm test`                                    | Unit and integration tests (integration needs Postgres) |
| `npm run lint` / `typecheck` / `format:check` | Static checks, also run in CI                           |
| `npm run openapi:write`                       | Regenerate the committed OpenAPI spec                   |
| `npm run job:privacy`                         | Process due data exports and erasures                   |
