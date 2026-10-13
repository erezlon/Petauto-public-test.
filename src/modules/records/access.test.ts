import { describe, expect, it } from 'vitest';
import { canSeeVisit, decideRecordAccess, type AccessFacts } from './access.js';

const pet = { ownerId: 'owner', deletedAt: null };
const goodVet = {
  isVetStaff: true,
  licenceVerified: true,
  clinicActive: true,
  grant: { canWrite: true },
  clinicAuthoredRecords: false,
};
const facts = (over: Partial<AccessFacts>): AccessFacts => ({ actorId: 'owner', pet, actorIsCustodian: true, ...over });

describe('decideRecordAccess', () => {
  it('owner sees their pet; nobody else without a clinic context', () => {
    expect(decideRecordAccess(facts({}))).toEqual({ allowed: true, access: { kind: 'owner' } });
    expect(decideRecordAccess(facts({ actorId: 'stranger', actorIsCustodian: false })).allowed).toBe(false);
    expect(decideRecordAccess(facts({ pet: { ...pet, deletedAt: new Date() } })).allowed).toBe(false);
    expect(decideRecordAccess(facts({ pet: null })).allowed).toBe(false);
  });

  it('vet with an active grant sees shared history and writes if allowed', () => {
    const d = decideRecordAccess(facts({ actorId: 'vet', actingClinicId: 'c1', vet: goodVet }));
    expect(d).toEqual({ allowed: true, access: { kind: 'vet', clinicId: 'c1', sharedHistory: true, canWrite: true } });
    const readOnly = decideRecordAccess(
      facts({ actorId: 'vet', actingClinicId: 'c1', vet: { ...goodVet, grant: { canWrite: false } } }),
    );
    expect(readOnly).toMatchObject({ access: { canWrite: false, sharedHistory: true } });
  });

  it('vet without a grant keeps read access to their own clinic’s records only', () => {
    const d = decideRecordAccess(
      facts({ actorId: 'vet', actingClinicId: 'c1', vet: { ...goodVet, grant: null, clinicAuthoredRecords: true } }),
    );
    expect(d).toEqual({
      allowed: true,
      access: { kind: 'vet', clinicId: 'c1', sharedHistory: false, canWrite: false },
    });
    expect(
      decideRecordAccess(facts({ actorId: 'vet', actingClinicId: 'c1', vet: { ...goodVet, grant: null } })).allowed,
    ).toBe(false);
  });

  it.each([
    ['not staff', { isVetStaff: false }],
    ['unverified licence', { licenceVerified: false }],
    ['inactive clinic', { clinicActive: false }],
  ])('denies a vet when %s', (_label, over) => {
    expect(
      decideRecordAccess(facts({ actorId: 'vet', actingClinicId: 'c1', vet: { ...goodVet, ...over } })).allowed,
    ).toBe(false);
  });

  it('a deleted pet loses shared history but its clinic keeps its own records', () => {
    const deleted = { ...pet, deletedAt: new Date() };
    expect(
      decideRecordAccess(facts({ actorId: 'vet', actingClinicId: 'c1', pet: deleted, vet: goodVet })).allowed,
    ).toBe(false);
    const own = decideRecordAccess(
      facts({ actorId: 'vet', actingClinicId: 'c1', pet: deleted, vet: { ...goodVet, clinicAuthoredRecords: true } }),
    );
    expect(own).toMatchObject({ allowed: true, access: { sharedHistory: false } });
  });
});

describe('canSeeVisit', () => {
  it('limits vets without shared history to their own clinic', () => {
    const own = { kind: 'vet' as const, clinicId: 'c1', sharedHistory: false, canWrite: false };
    expect(canSeeVisit(own, { clinicId: 'c1' })).toBe(true);
    expect(canSeeVisit(own, { clinicId: 'c2' })).toBe(false);
    expect(canSeeVisit({ ...own, sharedHistory: true }, { clinicId: 'c2' })).toBe(true);
    expect(canSeeVisit({ kind: 'owner' }, { clinicId: 'c2' })).toBe(true);
  });
});
