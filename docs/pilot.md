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

| Who                               | Tabs                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Vet at a clinic                   | Patients, More                                                                     |
| Clinic admin (manager, reception) | Patients (view only), Team (team, clinic details, weekly hours), More              |
| PetAuto admin                     | Admin (vet licences, clinics: team, details, hours, listing; reported posts), More |
| Anyone else                       | Clinic (what the app is for, and the vet licence form), More                       |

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
