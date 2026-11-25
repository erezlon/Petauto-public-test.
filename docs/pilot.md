# Clinic pilot

The pilot tests one bet: owners keep their pet's health file in PetAuto, and
clinics fill it. In pilot mode the server switches off everything else.

## Switching it on

In Render → Environment (or `.env`), set:

```
PILOT_MODE=true
```

After the redeploy:

- The shop, membership plans and sponsoring, and the AI assistant have no
  endpoints (they answer 404), and the app hides them.
- Everything that supports the health file stays: medical file, vaccines,
  sharing with clinics, care reminders and weight, vet finder and emergency
  list, lost pets, chat and groups.
- `GET /v1/app-config` reports `{"pilot": true, …}`. The app reads it at start-up;
  no new APK is needed to switch modes.

Set `PILOT_MODE=false` (or remove it) to bring the other features back. No data
is deleted either way.

## What clinics see

In the clinic app (below), and also in the owner app for anyone who is staff
at a clinic (a **Clinic** tab in place of the Shop tab):

- **Patients:** pets whose owners gave the clinic access, searchable by name,
  chip number or owner phone.
- **Look up by microchip:** opens the file if the clinic has access; otherwise
  says the owner must share it first (no owner details are shown).
- **A patient's file:** owner contact with a call button, the clinic's visit
  timeline, and **Record visit** (date, reason, diagnosis, treatment, notes,
  weight, vaccines with next due date). Only verified vets can record; the
  owner sees the visit in their app at once and gets vaccine reminders from it.

## The clinic app (PetAuto Clinic)

Clinic teams and PetAuto admins use a second app, **PetAuto Clinic**
(`com.petauto.clinic`, navy icon). It installs next to the owner app and uses
the same accounts and server. Its tabs depend on who logs in:

| Who                               | Tabs                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Vet at a clinic                   | Dashboard, Patients, Billing, More                                                                    |
| Clinic admin (manager, reception) | Dashboard, Patients (view only), Billing (incl. price list and settings), Team, More                  |
| PetAuto admin                     | Admin (platform overview, vet licences, clinics: team, details, hours, listing; reported posts), More |
| Anyone else                       | Clinic (what the app is for, and the vet licence form), More                                          |

On a desktop-width window (the web app at `/clinic`, or the desktop app) the
tabs become a side rail and the Patients screen shows the list beside the
selected file; the search box is focused on load and Enter opens the first
match. On a phone the same screens stack.

### Dashboard

Today's and this month's visits, patients, vaccines due in 30 days, open and
overdue tasks, unpaid invoices and what was paid this month; the day's
**agenda** (appointments with Confirm / Record visit / No-show / Cancel and
"Book for a patient"); a six-month chart of visits, new patients and
revenue; upcoming tasks; vaccine recalls (one tap sends the owner a
reminder, at most once per 14 days, or "Send all"); recent visits.

### Correcting a visit, attachments, notifications

Records are never edited in place. A vet of the clinic that wrote a visit can
**amend** it (a corrected version is added, with the reason; the owner sees
both) or mark it as **entered in error** (it stays in the file, faded, with
the reason, and no longer counts). Visits take **photos and reports**
(attached after the visit is saved, or later from the visit card); owners can
open them too. The desk (a clinic admin without the vet role) sees the owner
details, appointments, tasks and invoices of a patient, not the medical
records. The clinic app has its own **Notifications** screen (More, and the
bell on the desktop rail), and a vet whose licence was rejected can apply
again from the welcome screen.

### Appointments

Owners book from the app (a clinic card, or Medical → Book a visit) into free
slots computed from the clinic's weekly and special hours, in the clinic's
time zone; the clinic confirms, cancels with a reason, marks no-shows and
records the visit straight from the agenda, which completes the appointment.
Staff can book for a patient at the desk (confirmed at once). Clinic details
hold the switch for online booking and the slot length (10–60 minutes). The
owner gets notifications for confirmation, cancellation and a reminder the
day before.

### Desk shortcuts

On desktop, **Ctrl+K** opens a search palette (patients by name, owner,
phone, chip or member number; jumps to Dashboard, Patients, Billing, New
invoice, Tasks, Team) and **/** focuses the patients search; the member
number printed on the owner's card (and in its QR) finds the patient. When
recording a visit, **templates** per species (annual check-up with the core
vaccines, vaccination only, dental, post-op, skin, urinary, deworming) and
"Repeat last visit" fill the form; Ctrl+Enter saves. From a file:
**Message the owner** (a chat), **Certificate** (printable vaccination
certificate). Exports: patients and invoices as CSV (UTF-8 with BOM, opens
in Excel with Hebrew intact).

### Patients and CRM

Each patient row shows the last visit, the next vaccine due, open tasks and any
balance due. The file has sections for **Visits** (record a visit: one-tap
vaccine chips per species, Ctrl+Enter saves), **Clinic notes** (internal,
encrypted under the pet's key; owners do not see them), **Tasks** (follow-ups,
recalls, calls; assignable to a team member, who gets a notification), **AI
triage** and **Invoices**, plus a print button.

### Billing

Clinic admins set the legal name, tax id, invoice prefix, VAT rate (18% by
default), whether a draft invoice is opened for every recorded visit, whether
owners may pay online, and a footer (bank details). The **price list** holds
the clinic's services (code, name, VAT-inclusive price). An invoice is built
from price-list chips and free lines, saved as a draft, then **issued** (gets a
sequential number and notifies the owner), **marked paid** at the desk (card,
cash, transfer) or paid online by the owner, **voided** with a reason, and
**printed** (an A4 tax invoice / receipt page from the server). Overdue
invoices remind the owner every 7 days. Owners see their invoices under More →
My invoices. Online payments go through the payments provider (Stripe test
keys; the test server simulates them); the clinic is the seller, PetAuto the
tool. See the open flags F11 and F14 in [mvp-status.md](mvp-status.md) before
issuing real invoices.

### AI triage for vets

A verified vet with write access to the file describes the case and adds up to
four photos; Claude returns a summary, differentials with reasoning, urgency
(routine / soon / urgent / emergency), red flags, suggested work-up, questions
for the owner and what it saw in the photos. The note stays on the file,
labelled as AI assistance; the owner is notified and can read it with a
plain-language notice. The pet's file goes to the model without the owner's
name or contact details. It is decision support, not a diagnosis; the vet
remains responsible. Needs `ANTHROPIC_API_KEY` on the server; capped by
`AI_TRIAGE_DAILY_PER_VET` (40).

Demo accounts on the test server (all use the demo password):
`yael.barak@example.co.il` (verified vet), `clinic.manager@example.co.il`
(clinic admin), `omer.katz@example.co.il` (vet whose licence awaits review),
and the admin account from `SEED_ADMIN_EMAIL`.

## Onboarding a clinic

All in the clinic app:

1. **Create the clinic** if it's not in the directory: Admin → Clinics →
   New clinic (name, address, phone, and the city from a worldwide search,
   which also sets the country and time zone; location from the city or your
   phone). Clinics outside Israel work the same way; their opening hours are
   in their own local time.
2. **Each vet signs up and sends their licence number:** in PetAuto Clinic
   (the Clinic tab), or in the owner app under More → I'm a vet in pilot mode.
3. **Verify the licence:** Admin → Vet licences → Verify, after checking it
   against the Ministry of Agriculture register.
4. **Add the team:** Admin → Clinics → the clinic → add by e-mail as Vet or
   Clinic admin. A clinic admin can then add the rest from their Team tab.
5. **Owners share their file:** in the owner app, Medical → Sharing → choose
   the clinic → allow writing. The pet then appears in the clinic's Patients
   list.

The same steps are available through the API (`/docs` on the server).

## Before real data goes in

See the legal questions P1–P6 in the pilot plan document: the privacy basis
for pet records, the security level, hosting in the EU, record ownership and
retention, the clinic agreement, and the terms and privacy policy. The test
server is labelled for test data only until those are answered.
