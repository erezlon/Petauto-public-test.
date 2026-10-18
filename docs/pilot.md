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

Anyone who is staff at a clinic (vet or clinic admin) gets a **Clinic** tab in
the app, in place of the Shop tab:

- **Patients:** pets whose owners gave the clinic access, searchable by name,
  chip number or owner phone.
- **Look up by microchip:** opens the file if the clinic has access; otherwise
  says the owner must share it first (no owner details are shown).
- **A patient's file:** owner contact with a call button, the clinic's visit
  timeline, and **Record visit** (date, reason, diagnosis, treatment, notes,
  weight, vaccines with next due date). Only verified vets can record; the
  owner sees the visit in their app at once and gets vaccine reminders from it.

## Onboarding a clinic

Done by a PetAuto admin, through the API (`/docs` on the server shows every
endpoint and lets you try them after logging in as the admin):

1. **Create the clinic** if it's not in the directory: `POST /v1/clinics`
   (name, address, city, phone, location).
2. **Each vet signs up in the app**, then More → **I'm a vet** → licence number.
   This is shown only in pilot mode.
3. **Verify the licence:** `GET /v1/admin/vets` lists pending ones;
   `POST /v1/admin/vets/{userId}/review` with `{"decision":"VERIFIED"}` after
   checking it against the Ministry of Agriculture register.
4. **Add staff:** `POST /v1/clinics/{clinicId}/staff` with
   `{"email":"…","role":"VET"}` (or `CLINIC_ADMIN` for reception or a manager,
   who can see patients but not record visits). A clinic admin can add the
   rest of their staff the same way.
5. **Owners share their file:** in the app, Medical → Sharing → choose the
   clinic → allow writing. The pet then appears in the clinic's Patients list.

## Before real data goes in

See the legal questions P1–P6 in the pilot plan document: the privacy basis
for pet records, the security level, hosting in the EU, record ownership and
retention, the clinic agreement, and the terms and privacy policy. The test
server is labelled for test data only until those are answered.
