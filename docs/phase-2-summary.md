# Phase 2 summary: clinic directory and "vets near me"

Status: **ready for review**. All 132 tests pass (57 unit, 75 integration) against Postgres 16 + PostGIS 3.4, with 95% statement coverage.

## Decisions recorded from review

- **Q-S1:** only **verified organizations** can list homeless pets for sponsorship.
- **Q-S2:** a **sponsorship buys a membership plan** for the pet, with the sponsor as payer.
- Both are built in Phase 5. Q-S3 to Q-S5 (several sponsors per pet, multi-pet discount rules, what happens on adoption) are still open and only block Phase 5.

## What was built

**Data model** (migration `clinic_directory`)

- `Clinic`:
  - Localized name, address and city stored as `{ he, en?, ar? }`, plus a city slug and an E.164 phone.
  - Location is a `geography(Point, 4326)` column with a **GiST index**, which Prisma 7 now generates itself.
  - Clinics are either active or inactive, and support soft delete.
- `ClinicHours`: a weekly schedule in Israel local time. A day can have several intervals, so split shifts (09–13, 16–20) work.
- `ClinicSpecialHours`: date-specific overrides for holidays such as Yom Kippur or holiday eves. A day can be closed or have its own hours, with an optional note in each language.
- `Service`, a catalog of 12 services with categories that membership coverage rules will key on in Phase 5, and `ClinicService` with an indicative "from" price in agorot.
- `ClinicStaff`: a person can be a vet or a clinic admin, at several clinics.
- The database enforces time format, opening before closing, a well-formed special day, the city slug format, and that Hebrew is present.

**Endpoints** (13 new, 34 in total)

| Endpoint                                                | Who                                        | Notes                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/clinics/near?lat&lng&radiusKm&service&openNow` | public                                     | PostGIS `ST_DWithin` + `ST_Distance` on the WGS84 spheroid, nearest first. Radius up to 50 km. Paged by (distance, id). |
| `GET /v1/clinics?city&q&service`                        | public                                     | `q` matches the name or address in Hebrew, English or Arabic. Sorted by Hebrew name.                                    |
| `GET /v1/clinics/:clinicId`                             | public; managers also see inactive clinics | Includes hours, upcoming special hours, services and `openNow`.                                                         |
| `GET /v1/services`                                      | public                                     |                                                                                                                         |
| `POST /v1/clinics`                                      | platform admin                             | Creates the clinic, its hours and services in one transaction.                                                          |
| `PATCH /v1/clinics/:clinicId`                           | clinic admin, platform admin               | Only a platform admin can change `status`. Changing `location` moves the clinic in search.                              |
| `PUT …/hours`, `PUT …/special-hours`, `PUT …/services`  | clinic admin, platform admin               | Each replaces the whole set. Special hours: today up to one year ahead, and past entries are kept.                      |
| `GET / POST / DELETE …/staff`                           | clinic admin, platform admin               | Staff are added by e-mail. A vet must have a **verified licence**. A clinic admin can't remove the last clinic admin.   |
| `GET /v1/me/clinics`                                    | user                                       | The clinics where I work, and my roles there.                                                                           |

**Behaviour worth knowing**

- **"Open now" follows one set of rules everywhere.** Special hours for the date replace everything, including 24-hour status. Otherwise a 24-hour clinic is open, and otherwise the weekly hours for that day apply. All times are **Asia/Jerusalem** and handle the switch between winter and summer time. Overnight shifts are entered as two intervals (20:00–24:00 and 00:00–02:00).
- The rules exist twice: in TypeScript (`hours.ts`, which computes `openNow` in responses) and in SQL (the `openNow` search filter). **A test runs both against 4 schedules × 3 days × 11 times and requires them to agree.**
- Responses carry `display: { name, address, city }`, each with the best translation for `Accept-Language` plus its `dir` (rtl/ltr), next to the full `{ he, en, ar }` objects.
- Distances are checked in tests: within 1% of the expected value at 0.5, 2 and 4 km, and against an independent haversine calculation. Paging is checked for gaps and duplicates, including two clinics at exactly the same spot.
- The search point (lat/lng) is the user's location, which is personal data. It's never logged, because request logs already drop query strings.
- **Seed:** 12 services and **16 fictional clinics**: 6 in Jerusalem, 5 in Tel Aviv-Yafo and 5 in Haifa, including Arabic-speaking neighbourhoods (Beit Hanina, Ajami, Wadi Nisnas), three 24/7 hospitals, and realistic hours (split shift, continuous, Mon–Sat, open Saturday evening after Shabbat). The seed goes through the same validation and service code as `POST /v1/clinics`, and running it twice is a no-op. The brand names are invented, the phone numbers are placeholders, and the coordinates are real neighbourhood centres.

## Deviations from the Phase 0 proposal

- **Dropped `Clinic.verified`.** Only platform admins create clinics, so every clinic is vetted by definition. `status` (ACTIVE / INACTIVE) controls visibility instead.
- **Added `ClinicSpecialHours`** (holidays). Without it, `openNow` would be wrong on every chag.
- **Added `GET /v1/me/clinics`.** Clients need it to know which clinics a user manages.
- **Staff removal takes `?role=`**, because a person can hold both roles at a clinic.
- **Paging cursors are now opaque strings** (base64 JSON) instead of UUIDs, because sorting by distance or name needs a two-part position.
- **Added an `optional` auth level** to the route helper: anonymous callers are allowed, but a bearer token identifies the caller. Used for clinic details.

## Stubbed or deferred

| Item                     | Status                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Geocoding                | Admins enter lat/lng by hand. **Which geocoder? (GovMap, Google, Mapbox)** It would also give us Hebrew and Arabic addresses. |
| Holiday calendar         | Clinics enter holiday hours themselves. Pre-filling Israeli holidays (via `@hebcal/core`) is a small add-on if you want it.   |
| Text-search index        | `ILIKE` across 6 JSON fields with no index. Fine for hundreds of clinics. Add `pg_trgm` when the directory grows.             |
| Public rate limiting     | Search endpoints have no rate limit (scraping, enumeration). Same shared-store dependency as auth (ElastiCache).              |
| Staff-change audit trail | Adding and removing staff isn't audited yet. It will be once the audit log lands in Phase 3.                                  |

## Things I found worth knowing

- **The test harness was truncating PostGIS's `spatial_ref_sys`**, the table of coordinate-system definitions. After that, every geography query failed with "Cannot find SRID 4326". The reset now skips tables owned by extensions.
- **Prisma 7 can't `create()` a model that has a required PostGIS column**, so clinic inserts are raw SQL inside the same transaction as the Prisma writes. Reads and updates of other fields still go through Prisma. All the raw SQL lives in `clinics/repository.ts`.
- **On AWS RDS**, `CREATE EXTENSION postgis` needs the `rds_superuser` role. The role that runs migrations needs it, or the extension must be created once by hand before the first deploy.
- **Hebrew sorting** follows the database collation. On RDS I'd create the database with an ICU collation (`he-IL-x-icu`) so ordering matches what Hebrew readers expect.

## Open questions

1. Which geocoding provider should we use, if any, for the MVP?
2. Should holiday hours be pre-filled from the Hebrew calendar, or left to each clinic?
3. Should clinic admins be able to edit their clinic's name and location, or should those changes go through a platform admin? Today a clinic admin can edit everything except status.
4. The Phase 1 questions are still open: e-mail provider, `409 email_taken` on registration, and whether accounts waiting for deletion should be read-only.
