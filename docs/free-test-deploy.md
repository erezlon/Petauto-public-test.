# Free test deployment

A public test version of the PetAuto API that costs nothing: **Render** (free web
service) runs the API and **Neon** (free Postgres, with PostGIS) holds the
database. Setup takes about 15 minutes and needs no command line.

The production setup (`infra/terraform`, `docs/deploy.md`) is separate and
unchanged. It is not free: the load balancer, Fargate and the firewall alone cost
roughly $60–100 a month.

> **Test data only.** The demo runs in `DEMO_MODE`. It uses stand-ins for the paid
> services: one generated secret instead of AWS KMS, e-mails written to the log
> instead of sent, and simulated payments. Never enter real people's or real
> animals' medical data.

## What's different from production

|                                          | Production (AWS)                       | Free test (`DEMO_MODE`)                                              |
| ---------------------------------------- | -------------------------------------- | -------------------------------------------------------------------- |
| Medical-record encryption                | AWS KMS key                            | Key derived from `DEMO_SECRET` (same AES-256-GCM per-pet encryption) |
| Login tokens                             | RS256 key pair                         | HS256, key derived from `DEMO_SECRET`                                |
| E-mail                                   | Amazon SES                             | Written to the Render log (verification and reset links included)    |
| Payments (lost-pet rewards, memberships) | Stripe test mode                       | Simulated; Stripe test keys optional                                 |
| Photo and file uploads                   | S3                                     | Stored in the Neon database behind signed, expiring links (or R2)    |
| Scheduled jobs                           | EventBridge                            | Run inside the API every 5 minutes while it is awake                 |
| Database role                            | Least-privilege `petauto_app`          | The Neon owner role                                                  |
| Audit log                                | Hash chain, anchored to S3 Object Lock | Hash chain, not anchored                                             |
| Availability                             | Always on                              | Sleeps after 15 minutes idle; first request then takes ~30–60 s      |
| API docs page (`/docs`)                  | Off                                    | On                                                                   |

Everything else is the same code: permissions, the audit chain, validation,
he/en/ar errors, the clinic directory with distance search, rewards and
memberships.

## Step 1 — Database (Neon)

1. Sign up at **neon.com** (free plan, no card).
2. Create a project:
   - Postgres version: the default;
   - Region: **AWS Europe Central 1 (Frankfurt)**, the closest to Israel and to the Render server.
3. On the project dashboard, click **Connect** and copy the connection string. It
   looks like `postgresql://neondb_owner:…@ep-….eu-central-1.aws.neon.tech/neondb?sslmode=require…`.
   Either the pooled or the direct string works; the app switches to the direct
   one for migrations by itself.

## Step 2 — API (Render)

1. Sign up at **render.com** with your GitHub account, and allow Render to see
   the `erezlon/Pet-Auto` repository.
2. Click **New → Blueprint**, pick `erezlon/Pet-Auto`, branch `main`. Render reads
   `render.yaml` from the repository.
3. Render asks for two values:
   - `DATABASE_URL`: the Neon connection string from step 1.
   - `SEED_ADMIN_PASSWORD`: a password of your choice, 10 or more characters. All
     the demo accounts below use it.

   `DEMO_SECRET` is generated for you.

4. Click **Apply**. The first deploy takes about 5–10 minutes: it builds the
   image, creates the tables and loads the demo data. When it reads **Live**, your
   API is at the address Render shows, such as `https://petauto-demo.onrender.com`.

Every push to `main` redeploys automatically. New database migrations are applied
on start.

## Step 3 — Try it

Open **`https://<your-address>/docs`**. That's the interactive API page: every
endpoint, with **Try it out** buttons.

Demo accounts (password: your `SEED_ADMIN_PASSWORD`):

| E-mail                         | Role           | Data                                                           |
| ------------------------------ | -------------- | -------------------------------------------------------------- |
| `admin@petauto.local`          | Platform admin | Verifies clinics and organizations                             |
| `noa.levi@example.co.il`       | Pet owner      | Two pets (שוקו the dog, מיצי the cat), one encrypted vet visit |
| `avi.cohen@example.co.il`      | Pet owner      | לוקי the dog, one paid and one open invoice at the demo clinic |
| `yael.barak@example.co.il`     | Vet            | Works at the demo clinic (Rehavia): patients, visits, tasks    |
| `clinic.manager@example.co.il` | Clinic admin   | Runs the demo clinic: dashboard, billing settings, team        |
| `shelter@example.co.il`        | Shelter admin  | A verified organization with pets listed for sponsorship       |

16 fictional clinics in Jerusalem, Tel Aviv-Yafo and Haifa are loaded too.

To act as a user:

1. Call `POST /v1/auth/login` with an e-mail and the password.
2. Copy `accessToken` from the response.
3. Click **Authorize** (top of the page) and paste it in.

A token lasts 15 minutes; log in again, or use `POST /v1/auth/refresh`.

To test sign-up, call `POST /v1/auth/register`. No e-mail is sent. Instead, open
**Render → your service → Logs** and search for `verify-email`. Copy the `token`
from that line and call `POST /v1/auth/verify-email` with it. Password resets work
the same way (search for `reset-password`).

Some things to try:

- `GET /v1/clinics/near?lat=31.7767&lng=35.2345&radiusKm=5`: clinics near
  central Jerusalem.
- As Noa, open a pet's visits. The record is decrypted on the fly, and the read
  appears in `GET /v1/pets/{petId}/access-log`.

## Optional extras

**Bigger file storage (Cloudflare R2, 10 GB free, needs a card on file).** Without it, pet photos, attachments and data exports are kept in the Neon database (0.5 GB on the free plan; the app shrinks photos to about 100–200 KB). To move them to R2:

1. Create an R2 bucket.
2. Create an API token with _Object Read & Write_ on that bucket.
3. Add a CORS rule that allows `PUT` and `GET` from your test front end, if you have one.
4. In Render → Environment, add:
   - `S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`
   - `S3_BUCKET=<bucket name>`
   - `S3_REGION=auto`
   - `S3_FORCE_PATH_STYLE=true`
   - `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` from the token

**Real Stripe test-mode payments (free).**

1. In Render, add:
   - `PAYMENTS_PROVIDER=stripe`
   - `STRIPE_SECRET_KEY=sk_test_…`
2. Point a Stripe test webhook at `https://<your-address>/v1/webhooks/payments`.
3. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.

Live keys are refused in `DEMO_MODE`.

**AI pet assistant (paid per use).** The assistant is off until you add an
Anthropic API key. In Render → Environment, add `ANTHROPIC_API_KEY=sk-ant-…`
(from console.anthropic.com). Optional: `AI_MODEL` (default `claude-opus-5-5`)
and `AI_DAILY_MESSAGES_PER_USER` (default 60). Each insight or answer is a paid
API call, so set a spending limit in the Anthropic console. Without the key the
app shows "not switched on for this server yet".

**One-tap demo logins (presentations).** The welcome screen can show a "Try the
demo as…" card with one chip per demo account, so a presenter logs in without
typing a password (`POST /v1/auth/demo-login`). Off by default; anyone who knows
the address can use it once it is on, so switch it on for the presentation and
off afterwards.

| Variable             | Default               | Meaning                                                                                                                                 |
| -------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `DEMO_LOGIN_ENABLED` | `false`               | `true` lists the demo accounts in `GET /v1/app-config` and accepts them on `/v1/auth/demo-login`. Only valid together with `DEMO_MODE`. |
| `SEED_ADMIN_EMAIL`   | `admin@petauto.local` | The seeded platform admin; also the "PetAuto admin" demo chip.                                                                          |

**Keep it awake.** `.github/workflows/keep-awake.yml` calls `/healthz` every
10 minutes, so the server rarely sleeps (Render's 750 free hours a month cover
one always-on service). It runs from `main` once merged. Set the repository
variable `KEEP_AWAKE=off` to stop it, or `DEMO_URL` to point it at another
address. GitHub pauses scheduled runs after 60 days without commits; turn it
back on from the Actions tab. When it does sleep, the app shows "Connecting to
PetAuto…" and waits for it.

## Things to know

- **Never change or delete `DEMO_SECRET`.** Existing medical records would become
  unreadable and everyone would be logged out. To start over, reset the database
  instead (below).
- **Start over with fresh demo data:**
  1. In Neon, delete the database and create it again (or reset the branch).
  2. In Render, click **Manual Deploy → Deploy latest commit**.
- **Free-plan limits:**
  - Neon: 0.5 GB of storage, and the database sleeps after 5 minutes idle (wakes in about a second).
  - Render: 512 MB of memory; the demo uses about 200 MB.

## Troubleshooting

| Symptom                                                                                         | Cause and fix                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Log shows `dist/src/server.js` and `DATABASE_URL: Invalid input`, then "no open ports detected" | The service was created by hand and builds the production `Dockerfile` instead of the demo one. In Render → Settings, set **Dockerfile Path** to `./Dockerfile.demo`; in Environment, add `DATABASE_URL`, `SEED_ADMIN_PASSWORD`, `DEMO_SECRET` (**Generate**), `TRUST_PROXY=1` and `AUTH_RATE_LIMIT_MAX=100` (as in `render.yaml`); then **Manual Deploy**. |
| Deploy fails with `DATABASE_URL is not set` or a connection error                               | Check the Neon string in Render → Environment; it must start with `postgresql://` and contain `sslmode=require`.                                                                                                                                                                                                                                            |
| Deploy fails with `DEMO_MODE needs DEMO_SECRET`                                                 | The generated value is missing; add `DEMO_SECRET` with **Generate**.                                                                                                                                                                                                                                                                                        |
| `Set SEED_ADMIN_PASSWORD (10+ chars)` in the log                                                | The password is shorter than 10 characters; change it and redeploy.                                                                                                                                                                                                                                                                                         |
| First request is slow or times out                                                              | The service was asleep; wait a minute and retry.                                                                                                                                                                                                                                                                                                            |
| `401` on every call                                                                             | The token expired after 15 minutes; log in again and re-authorize.                                                                                                                                                                                                                                                                                          |
