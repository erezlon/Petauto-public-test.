# Demo script

A ten-minute walkthrough of PetAuto on the test server, for showing the
product to clinics, partners or investors. Everything below runs on
`https://petauto-demo-khpu.onrender.com` with fictional data; the server
sleeps when idle, so open both apps a minute before you start.

## Before you present

- Open **`/clinic`** in a desktop browser (Chrome or Edge, window at least
  1100 px wide) and **`/app`** on a phone, or in a second browser window at
  phone width. Both can be installed as apps from the address bar.
- Demo accounts (password: the `SEED_ADMIN_PASSWORD` set on Render):
  - `yael.barak@example.co.il` — vet at "מרפאה וטרינרית אלון – רחביה"
  - `clinic.manager@example.co.il` — clinic admin at the same clinic
  - `admin@petauto.local` — PetAuto admin
  - `noa.levi@example.co.il` — owner of שוקו (dog) and מיצי (cat), shared with the clinic
  - `avi.cohen@example.co.il` — owner of לוקי, with one paid and one open invoice
- Optional: set `ANTHROPIC_API_KEY` on Render to show the AI assistant and
  the vet triage assistant live; without it both are hidden and you show the
  screenshots instead.
- Say up front: test server, fictional data, legal texts are drafts.

## Act 1 — The owner (phone, 3 minutes)

1. **Welcome screen.** The language chips (120 languages), the terms and
   privacy links, the "what happens with my data" summary. Log in as Noa.
2. **Home.** The greeting, the pet switcher, the digital member card with the
   member number and microchip, the services grid, reminders.
3. **Medical file.** Visits timeline, vaccinations with due dates, the
   disclaimer line, Privacy & sharing: which clinics can see the file and the
   access log.
4. **Emergency.** Clinics open now, nearest first, with the "PetAuto is not an
   emergency service" notice.
5. **More → My invoices.** Open the issued invoice, pay it (test payment),
   show the receipt. Then More → Legal and privacy → the privacy policy.

## Act 2 — The clinic (desktop, 5 minutes)

6. **Dashboard** (log in as Yael). Today's numbers, upcoming tasks with an
   overdue one, vaccine recalls with one-tap owner reminders, recent visits.
7. **Patients.** Type in the search box and press Enter; the file opens
   beside the list. Point at the row: last visit, next vaccine, open tasks,
   balance due.
8. **Record a visit.** Reason, diagnosis, weight, one tap on "Rabies"; Ctrl+Enter
   saves. The owner sees it immediately, and a draft invoice is opened.
9. **Clinic notes and tasks.** Add a note (owners never see them); add a
   follow-up task assigned to the manager.
10. **AI triage** (if the key is set). Describe a case, add a photo, get the
    summary, differentials, urgency, red flags and work-up. Show the owner's
    view of the same note on the phone.
11. **Billing.** Open the draft from step 8, add a line from the price list,
    issue it, print the tax invoice, mark it paid at the desk. Switch to the
    manager to show the price list and billing settings.

## Act 3 — PetAuto admin (1 minute)

12. Log in as the admin in the clinic app: the platform overview, the vet
    licence queue (verify one), clinics and their teams, reported posts.

## Closing points

- One code base: Android apps for owners and clinics, a web app and PWA, and
  a desktop app for macOS and Windows.
- Medical records are encrypted per pet; every access is logged and the owner
  can see who looked.
- The clinic owns its records, notes and invoices; PetAuto is the tool.
- What is still open before real data: lawyer review of the drafts, the
  hosting region, invoice compliance (see `mvp-status.md`, flags F3, F8,
  F11–F16).

## Reset

The demo data is idempotent: redeploying re-creates anything missing without
touching what people added. To start completely fresh, reset the database in
Neon and redeploy (see `free-test-deploy.md`).
