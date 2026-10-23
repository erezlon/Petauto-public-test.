# Going live

How to run PetAuto for real people and real animals, while keeping the free
demo server for presentations. Two hosting shapes are supported:

| Shape                      | Where                                                                 | For                                                                      |
| -------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Hosted** (this document) | Render (or any Docker host) + Postgres (Neon, Render) + an S3 bucket  | A first launch with a handful of clinics; one container, no cloud team   |
| **AWS** (`deploy.md`)      | Terraform: ECS Fargate, RDS, KMS, SES, WAF, Object Lock audit anchors | Scale and the strictest controls; needs an AWS account and a first apply |

Both run the same image and code. The hosted shape is `Dockerfile.demo` with
`DEMO_MODE=false`; the demo is the same file with `DEMO_MODE=true`. Nothing
else in the code decides what is "demo": the environment does.

## What you need before the first deploy

1. **A domain** for the API, e.g. `api.petauto.co.il`. The web app is served by
   the API at `/app` (owners) and `/clinic` (clinics), so one domain is enough.
2. **Postgres 16 with PostGIS**: Neon (paid plan for always-on), Render Postgres,
   or your own. Keep the connection string with `sslmode=require`.
3. **An S3-compatible bucket** for photos, attachments and exports: Cloudflare
   R2 (`S3_REGION=auto`, `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`,
   `S3_FORCE_PATH_STYLE=true`), Backblaze B2, or AWS S3. Private bucket; the API
   hands out short-lived signed links.
4. **A mailbox with SMTP** for verification, password-reset and notification
   e-mails: Postmark, Brevo, Mailgun, Google Workspace, Microsoft 365… Set up
   SPF and DKIM for the sending domain, or the mail lands in spam.
5. **Stripe** account (test keys until the payments review in `mvp-status.md`
   flags F1/F2 is done; `ALLOW_LIVE_PAYMENTS=true` switches to live keys).
6. **Keys** (generate once, store in a password manager, never in git):

   ```bash
   # Login-token key pair (RS256)
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out jwt-private.pem
   openssl pkey -in jwt-private.pem -pubout -out jwt-public.pem
   # Master key for medical-record encryption (32 bytes). Losing it loses every record.
   openssl rand -base64 32
   ```

7. Optional: an **Anthropic API key** for the owner assistant and the vet triage
   assistant (both are hidden without it), and a **Redis** (`REDIS_URL`) if you
   run more than one API instance.

## Deploy on Render (about 30 minutes)

1. Create the database and the bucket, and get the SMTP credentials.
2. In Render, **New → Blueprint**, point it at this repository and choose
   `render.production.yaml`. Render asks for every `sync: false` value; the
   comments in the file say what each one is. The important ones:
   - `DEMO_MODE=false`, `NODE_ENV=production`, `JOBS_IN_PROCESS=true` (set by the blueprint);
   - `PUBLIC_API_URL=https://api.your-domain`, `APP_BASE_URL=https://api.your-domain/app`,
     `CORS_ORIGINS=https://api.your-domain`;
   - `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`: the first PetAuto admin, created
     on the first start (change the password in the app, then remove the variable);
   - `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY`: paste the PEM files (Render keeps newlines);
   - `LOCAL_KMS_MASTER_KEY`: the 32-byte key. **Back it up.** Rotating it needs
     a re-encryption job that does not exist yet (flag F3 in `mvp-status.md`).
3. First start: `scripts/start.mjs` applies the migrations, creates the admin
   account and starts the API. `/readyz` answers `{"status":"ready"}` when it is up.
4. Add the custom domain in Render (TLS is automatic), then set
   `PUBLIC_API_URL`, `APP_BASE_URL` and `CORS_ORIGINS` to it.
5. Log in as the admin at `https://api.your-domain/clinic` and
   - create the clinics (Admin → Clinics), invite their managers and vets,
     verify the vets' licences against the Ministry register;
   - optionally add membership plans and store products (Admin).
6. Point Stripe's webhook at `https://api.your-domain/v1/payments/webhook`
   (`STRIPE_WEBHOOK_SECRET`).

Scheduled work (appointment reminders, vaccine recalls, invoice reminders,
privacy requests, membership renewals, maintenance) runs inside the API every
`DEMO_JOBS_INTERVAL_MIN` minutes (default 5) because `JOBS_IN_PROCESS=true`.

### Any other Docker host

```bash
docker build -f Dockerfile.demo -t petauto .
docker run -p 3000:3000 --env-file production.env petauto
```

with the same variables. Put a TLS-terminating proxy in front and set
`TRUST_PROXY` to the number of proxy hops.

## The apps

- **Web / PWA**: `https://api.your-domain/app` and `/clinic`. Installable from
  the browser's menu on Android, iOS and desktop; nothing to publish.
- **Android** (`mobile/`): the release job in `.github/workflows/android.yml`
  builds signed bundles (`.aab`, for the Play Store) and APKs for both apps when
  these repository secrets exist:
  - `API_URL`: `https://api.your-domain` (the server the apps talk to; without it
    they default to the public demo server, and the user can change it on the welcome screen);
  - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
    `ANDROID_KEY_PASSWORD`: an upload keystore, created once with
    `keytool -genkeypair -v -keystore upload.keystore -alias petauto -keyalg RSA -keysize 2048 -validity 10000`
    and encoded with `base64 -w0 upload.keystore`.

  Locally: `cd mobile && VITE_API_URL=https://api.your-domain npm run build && npx cap sync android && cd android && ANDROID_KEYSTORE_FILE=… ./gradlew bundleOwnerRelease bundleClinicRelease`.
  Play Store listing: package names `com.petauto.app` and `com.petauto.clinic`,
  privacy policy URL `https://api.your-domain/app` → More → Legal and privacy
  (the texts are drafts until a lawyer has reviewed them, flag F15).

- **Desktop** (`desktop/`): the GitHub Action builds macOS and Windows installers
  that load `https://api.your-domain/clinic`; set the server in the app's first-run dialog.

## Keeping the demo

The showcase server (`render.yaml`, `docs/free-test-deploy.md`, `docs/demo.md`)
stays a separate Render service with `DEMO_MODE=true` and its own database.
`DEMO_LOGIN_ENABLED=true` on that service turns on the one-tap demo logins for
presentations; it is refused when `DEMO_MODE` is off, so it can never leak into
production. The apps can point at either server (welcome screen → server).

## Before real data: the go-live checklist

- [ ] Legal texts reviewed by a lawyer (terms, privacy policy, medical-data
      notice, AI notice, clinic agreement) and the versions bumped
      (`TERMS_VERSION`, `PRIVACY_POLICY_VERSION`) so users accept them again.
- [ ] Data-protection registration and the data-processing agreement with each
      clinic (`mvp-status.md`, F8, F11).
- [ ] Hosting region decided with the lawyer (Frankfurt for Render/Neon; `il-central-1` on AWS).
- [ ] Backups: Neon/Render point-in-time recovery turned on; a weekly manual
      `pg_dump` kept off-site; the `LOCAL_KMS_MASTER_KEY` and JWT keys in a password manager.
- [ ] Monitoring: Render health checks and alerts on, log drain to your log
      service, `/healthz` watched from outside (UptimeRobot or similar).
- [ ] Invoices: Tax Authority allocation numbers and certified bookkeeping
      export are still open (F14); until then, clinics issue their official
      invoices in their own software and use PetAuto's as the customer copy.
- [ ] Stripe live keys only after the payments review (F1, F2).
- [ ] Rate limits: `AUTH_RATE_LIMIT_MAX=20` per IP per 15 minutes (the demo uses 100).
- [ ] A support address shown to users (`MAIL_FROM` replies go somewhere read).

## Operating

- **Upgrades**: merge, then deploy the tag you tested; migrations run on start.
  Old app versions keep working with a newer server (new fields are optional).
- **Admin tasks** live in the clinic app's Admin tab: vet licences, clinics,
  organizations, reported posts, plans and products.
- **Audit**: every access to a medical record is in the hash-chained audit
  log; `GET /v1/admin/audit/verify` checks the chain (the AWS shape also anchors it).
- **Erasure**: owners request erasure in the app; the privacy job executes it
  after `ERASURE_GRACE_DAYS` (30).
