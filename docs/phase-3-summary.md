# Phase 3 summary: medical records

Status: **ready for review**. All 178 tests pass (75 unit, 103 integration), with 94% statement coverage. The built server was smoke-tested end to end.

## Decisions I made (you delegated these; each can be overturned)

| #   | Question                            | Decision                                                                                                                                                                                                                                                                                                                           |
| --- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Q1: who sees which records          | **The owner sees everything** about their pet. A vet acts for one clinic at a time. With an active owner grant to that clinic, the vet sees the pet's **full history**. Without one, the vet sees **only records that clinic wrote** (its own clinical record, which it must keep). **Platform admins never see medical content.** |
| D2  | Q1: emergency (break-glass) access  | **Not built.** Without an owner grant, a vet can still record nothing. An emergency override is a policy decision in its own right; see open questions.                                                                                                                                                                            |
| D3  | Q8: chip lookup                     | Verified vets (acting for a clinic) and platform admins only. Returns name, species, breed and sex, plus whether the clinic already has access. **No owner details.** Contacting the owner through the platform belongs with lost pets (Phase 4).                                                                                  |
| D4  | Q9: malware scanning                | Attachments start as `PENDING_UPLOAD` and can't be downloaded until they're confirmed as `READY`. Scanning is GuardDuty Malware Protection for S3 in the infrastructure, which plugs into that same status. Not built yet.                                                                                                         |
| D5  | F3: erasure versus record retention | Behind `ERASURE_RECORDS_MODE`, **default `retain`**. Retain revokes every grant, and each clinic keeps read access to its own records. `shred` destroys the pet's data key and files. **This still needs legal confirmation**; switching is a config change.                                                                       |
| D6  | Medical-data consent                | Granting a clinic access requires `MEDICAL_DATA_PROCESSING` consent. **Withdrawing it revokes every grant.** Deleting a pet also revokes its grants.                                                                                                                                                                               |
| D7  | Phase 2 questions                   | **No geocoding provider in the MVP** (admin-curated coordinates are enough). **Holiday hours are entered by clinics.** Clinic admins can edit their clinic's name and location.                                                                                                                                                    |
| D8  | Phase 1 questions                   | **SES** for e-mail, wired up with the infrastructure (the stub remains until then). **Keep `409 email_taken`** (it's rate-limited). An account waiting for deletion **stays usable** until the deletion runs.                                                                                                                      |

## What was built

**Encryption** (`src/lib/crypto/`)

- Envelope encryption with **one data key per pet**. AWS KMS issues each key, bound to the pet id, so a wrapped key copied onto another pet's row can't be unwrapped.
- Every field is encrypted with AES-256-GCM using a fresh random IV, in a versioned format. Each ciphertext is **bound to its pet, field and record**, so it can't be moved to another row or field.
- Encrypted: reason, diagnosis, treatment, notes, the amendment reason, the error reason, and attachment **file names**.
- Kept in clear: weight (for trends) and vaccination codes and dates (so due-date reminders can be queried). These are still access-controlled and audited.
- Unwrapped keys are cached in memory for 5 minutes and zeroed when evicted.
- **Reads never create keys**, so a shredded pet stays shredded.
- `KMS_MODE=local` uses a local master key for dev and tests. Production refuses to start without `KMS_MODE=aws`.

**Records** (`src/modules/records/`)

- **Access grants**: given and revoked by the owner, optionally read-only or expiring, at most one active grant per clinic (enforced by a database index).
- **Visits**: create, list (newest first, paged, `includeHistory`), read, **amend** and **entered-in-error**. Visits are **append-only**: an amendment is a new version linked to the one it replaces. Only the clinic that wrote a visit can amend or retract it. If two amendments race, exactly one wins (tested).
- **The database enforces immutability** with triggers. Changing a visit's content, deleting a visit, or editing an audit row fails even through direct SQL.
- **Vaccinations**: a catalog in Hebrew, English and Arabic covering dogs, cats and rabbits. Only vaccinations from current visit versions are listed, with next due dates.
- **Attachments**: PDF, images or DICOM up to 25 MB, uploaded straight to S3 through a signed URL that fixes the type and exact size.
  - Upload confirmation checks the stored object; a mismatch is rejected and deleted.
  - Downloads are 5-minute signed URLs that carry the original file name.
  - S3 object keys never contain file names.
- **Clinic patient list** for the clinic's vets and clinic admins, with owner contact details.
- **Chip lookup**, as described in D3.

**Audit** (`src/modules/audit/`)

- Every read, list, write, grant, revoke, upload, download URL, lookup, export and shred is recorded, **including denials, with the reason**. Each entry records actor, role, clinic, request id, IP and user agent. Entries hold **metadata only, never medical content**.
- Writes are audited **inside the same transaction** as the change. Reads are audited **before the data is returned**, so a failed audit write fails the request.
- **Hash chain**: each row's hash covers its content and the previous row's hash. `npm run audit:verify` checks the whole chain, and a test shows it catches a forged entry.
- **Owner access log** (`GET /v1/pets/:petId/access-log`): the owner sees who touched their pet's records, with vet and clinic names.
- **Admin audit query** (`GET /v1/admin/audit`): reading the log is itself audited.

**Privacy integration**

- The data export now includes decrypted medical records and grants, and is audited per pet.
- Erasure works in both modes. The tests show that in retain mode each clinic keeps only its own records, and in shred mode records read back as `contentAvailable: false` instead of failing.

**Seed**: a verified demo vet at the Rehavia clinic, consent and a grant for the demo dog, and one visit with a rabies vaccination. All of it goes through the real services, so it's encrypted and audited.

## Deviations from the Phase 0 proposal

- **One data key per pet, not per user.** It is the unit we'd shred, and records belong to the animal.
- **Added `statusReasonEnc`** (why a visit was retracted), separate from `changeReasonEnc` (why a new version exists), so the immutability trigger can stay strict.
- **Added**:
  - the owner access log;
  - `contentAvailable` on visits;
  - `/complete` and `/download-url` attachment paths under `/v1/visits/:visitId/attachments/:attachmentId`.
- **Vets pass `clinicId`** (query string or body) to say which clinic they're acting for. That makes every access explicit and auditable, instead of combining access across all their clinics.

## Stubbed or deferred

| Item                                         | Status                                                                                                                                                                            |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Emergency (break-glass) access               | Not built (D2).                                                                                                                                                                   |
| Malware scanning                             | Infrastructure (D4).                                                                                                                                                              |
| Abandoned uploads                            | A `PENDING_UPLOAD` that is never confirmed leaves a row and maybe an object. Needs a cleanup job and an S3 lifecycle rule.                                                        |
| Owner downloads of attachments in the export | The export lists attachment metadata. The files themselves are still fetched one by one through download URLs.                                                                    |
| Audit throughput                             | Audit inserts are serialized by a database lock so the chain stays linear. That's fine at MVP volume. If it becomes a bottleneck, the chain can be split per pet.                 |
| Audit log retention and anchoring            | No retention policy yet. Periodically writing the latest chain hash somewhere external (e.g. S3 Object Lock) would detect even a full rewrite of the log by a database superuser. |
| KMS key rotation                             | AWS KMS rotates the master key automatically. Re-wrapping per-pet keys isn't needed for that. Rotating per-pet keys themselves isn't built.                                       |
| Staff-change audit trail                     | Adding and removing clinic staff isn't audited yet (carried over from Phase 2).                                                                                                   |

## Things I found worth knowing

- **Reads were creating keys.** After a pet's key was shredded, the first read generated a new, useless key. Harmless, but it would show a key existing for erased data. Fixed, and tested.
- **Encrypting before the transaction opens** keeps KMS latency (a network call in AWS) out of database locks, including the audit chain lock.
- **Prisma 7 driver errors** surface the violated index name, which is how a concurrent amendment becomes a clean `409` (via the `Visit_supersedesId_key` index).
- My local Postgres process stopped once mid-session (the container likely paused). Data was intact, and nothing in the repo is affected.

## Open questions

1. **D2: emergency access.** Do you want break-glass access (a vet at a verified clinic can open a pet's history without a grant, with a mandatory reason, an immediate notification to the owner, and a review queue)? It's common in human health systems.
2. **D5 / F3:** legal confirmation of `retain` versus `shred`, and how long records must be kept.
3. **Should the owner be notified** (once e-mail is wired) whenever a new clinic reads their pet's records for the first time?
4. **Next phase**: Phase 4 (lost-pet rewards) depends on **F1, Stripe availability in Israel**. I can build it behind the `PaymentsProvider` interface against Stripe test mode while you check, or you can tell me which payment provider to use.

---

## Addendum: follow-ups after "do all with the recommended options"

Built (open questions 1 and 3 above, plus the carried-over staff audit item):

- **Emergency (break-glass) access**, `POST /v1/pets/:petId/emergency-access`. Safeguards:
  - verified vets at an active clinic only, with a mandatory reason (stored encrypted);
  - read/write access for 24 hours;
  - the **owner is notified immediately** (in-app and e-mail) and can revoke it;
  - **owners can opt a pet out** (`emergencyAccessAllowed`);
  - **a cap of 10 per vet per day**;
  - every use goes to an **admin review queue**, where an INAPPROPRIATE finding revokes the access immediately;
  - an owner's own grant to the same clinic supersedes the emergency grant.
- **Notifications**: an in-app inbox (`/v1/me/notifications`) plus e-mail for important types. Payloads use an allow-list of keys (ids and names only), so medical content can't reach an inbox or an e-mail. Owners are notified on emergency access and on new visits. Notifications are included in data exports and deleted on erasure.
- **Clinic staff changes are audited** (`CLINIC_STAFF` GRANT and REVOKE).
- Admins reviewing an emergency can see the vet's **justification**, never the medical record. This is a deliberate, narrow exception to D1, and it is audited.
