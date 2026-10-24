# Demo script

A twelve-minute walkthrough of PetAuto on the test server, for showing the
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
- Optional: set `DEMO_LOGIN_ENABLED=true` on Render for the presentation and
  the welcome screen shows a "Try the demo as…" card: one tap logs in as
  Noa, Avi, Dr Yael, Ronit or the admin, no password typed on stage. Switch
  it off afterwards.
- Optional: set `ANTHROPIC_API_KEY` on Render to show the AI assistant and
  the vet triage assistant live; without it both are hidden and you show the
  screenshots instead.
- The seed gives the Rehavia clinic 11 patients, 37 visits over 18 months,
  invoices in every state (3 drafts, 5 issued — one 20 days overdue —, 30
  paid, 1 void), 12 tasks, 8 clinic notes, a stored AI triage note, and
  appointments: five today (one completed, one no-show, two confirmed, one
  awaiting confirmation) and six more this week.
- Say up front: test server, fictional data, legal texts are drafts.

## Act 1 — The owner (phone, 4 minutes)

1. **Welcome screen.** The language chips (120 languages), the terms and
   privacy links, the "what happens with my data" summary. Log in as Noa
   (or tap her demo chip).
2. **Home.** The greeting, the pet switcher, the digital member card with the
   member number, microchip and QR, the services grid, reminders.
3. **Medical file.** Visits timeline, vaccinations with due dates, the
   disclaimer line, Privacy & sharing: which clinics can see the file and the
   access log.
4. **Book a visit.** Medical → Visits → "Book a visit": the clinic chip, the
   14-day strip, the free slots (from the clinic's opening hours), a reason,
   confirm. The success card offers "Add to calendar". Home now shows the
   next appointment at the top of the reminders.
5. **Member card.** Tap the card on Home: a large QR with the member number
   and microchip, "show this at the clinic".
6. **Emergency.** Clinics open now, nearest first, with the "PetAuto is not an
   emergency service" notice.
7. **Invoices and documents.** Log in as Avi: More → My invoices → open the
   issued invoice → Pay (test payment) → the receipt. Medical →
   Vaccinations → "Vaccination certificate": the printable rabies proof for
   the dog licence. Then More → Legal and privacy → the privacy policy.

## Act 2 — The clinic (desktop, 6 minutes)

8. **Dashboard** (log in as Yael). Today's numbers, the day's agenda
   (confirm the request that just came in from the phone; "Arrived" checks a
   patient in and highlights the row for the vet), the six-month chart,
   upcoming tasks with overdue ones, vaccine recalls with "Send all", recent
   visits. A clinic that is not set up yet sees a setup checklist here instead.
9. **Ctrl+K.** Type three letters of a pet's name; Enter opens the file. Or
   type a member number from the owner's card in the Patients search.
10. **Patients.** The file beside the list: last visit, next vaccine, open
    tasks, balance due. "Message the owner" opens a chat; "Certificate"
    prints the vaccination certificate.
11. **Record a visit.** Tap the "Annual check-up" template (or "Repeat last
    visit"): fields and vaccines fill in; Ctrl+Enter saves. From the agenda,
    "Record visit" completes the appointment with the visit. A draft invoice
    is opened.
12. **Clinic notes and tasks.** Add a note (owners never see them); add a
    follow-up task assigned to the manager.
13. **AI triage** (if the key is set). Describe a case, add a photo, get the
    summary, differentials, urgency and suggested next steps. Show the
    owner's view of the same note on the phone.
14. **Billing.** Open the draft from step 11, add a line from the price list,
    issue it, print the tax invoice, mark it paid at the desk; "Export CSV"
    for the accountant. Switch to the manager to show the price list, the
    billing settings and the online-booking settings (clinic details).

## Act 3 — PetAuto admin (1 minute)

15. Log in as the admin in the clinic app: the platform overview, the vet
    licence queue (verify one), clinics and their teams, reported posts.

## Closing points

- One code base: Android apps for owners and clinics, a web app and PWA, and
  a desktop app for macOS and Windows.
- Medical records are encrypted per pet; every access is logged and the owner
  can see who looked.
- The clinic owns its records, notes, appointments and invoices; PetAuto is
  the tool.
- What is still open before real data: lawyer review of the drafts, the
  hosting region, invoice compliance (see `mvp-status.md`, flags F3, F8,
  F11–F16).

## Reset

The demo data is idempotent: redeploying re-creates anything missing without
touching what people added. Today's appointments are anchored to the day the
seed first ran; to refresh them, or to start completely fresh, reset the
database in Neon and redeploy (see `free-test-deploy.md`).
