import { describe, expect, it } from 'vitest';
import { eligibility, estimateCoverage, quotePrice, type PricingRuleInput } from './pricing.js';

const rules: PricingRuleInput[] = [
  { planId: null, fromCount: 2, discountPercent: 10 },
  { planId: null, fromCount: 3, discountPercent: 15 },
];

describe('quotePrice (multi-pet discount)', () => {
  it.each([
    [1, 0, 9900],
    [2, 10, 8910],
    [3, 15, 8415],
    [7, 15, 8415],
  ])('membership #%i gets %i%% off', (position, discount, price) => {
    expect(quotePrice(9900, position, 'plan', rules)).toEqual({
      position,
      basePriceAgorot: 9900,
      discountPercent: discount,
      priceAgorot: price,
    });
  });

  it('prefers a plan-specific rule over a global one at the same position', () => {
    const withPlan = [...rules, { planId: 'premium', fromCount: 2, discountPercent: 20 }];
    expect(quotePrice(10000, 2, 'premium', withPlan).discountPercent).toBe(20);
    expect(quotePrice(10000, 2, 'basic', withPlan).discountPercent).toBe(10);
  });

  it('rounds to whole agorot', () => {
    expect(quotePrice(4999, 2, 'p', rules).priceAgorot).toBe(4499); // 4499.1
  });
});

describe('eligibility', () => {
  const plan = { active: true, species: ['DOG', 'CAT'], maxEntryAgeMonths: 96 };
  const today = new Date('2026-10-13T00:00:00Z');
  it('checks species, entry age and plan availability', () => {
    expect(eligibility({ plan, pet: { species: 'DOG', dateOfBirth: new Date('2020-01-01') }, today })).toEqual({
      eligible: true,
    });
    expect(eligibility({ plan, pet: { species: 'RABBIT', dateOfBirth: null }, today })).toMatchObject({
      eligible: false,
    });
    expect(eligibility({ plan, pet: { species: 'CAT', dateOfBirth: new Date('2010-01-01') }, today })).toMatchObject({
      eligible: false,
      reason: expect.stringMatching(/96 months/),
    });
    expect(eligibility({ plan, pet: { species: 'CAT', dateOfBirth: null }, today })).toMatchObject({
      eligible: false,
      reason: expect.stringMatching(/Date of birth/),
    });
    expect(
      eligibility({ plan: { ...plan, active: false }, pet: { species: 'DOG', dateOfBirth: null }, today }).eligible,
    ).toBe(false);
    expect(
      eligibility({
        plan: { active: true, species: [], maxEntryAgeMonths: null },
        pet: { species: 'REPTILE', dateOfBirth: null },
        today,
      }).eligible,
    ).toBe(true);
  });

  it('counts months exactly at the boundary', () => {
    const p = { active: true, species: [], maxEntryAgeMonths: 12 };
    expect(eligibility({ plan: p, pet: { species: 'DOG', dateOfBirth: new Date('2025-10-13') }, today }).eligible).toBe(
      true,
    ); // 12 months
    expect(eligibility({ plan: p, pet: { species: 'DOG', dateOfBirth: new Date('2025-09-12') }, today }).eligible).toBe(
      false,
    ); // 13 months
  });
});

describe('estimateCoverage', () => {
  const rule = {
    serviceCategory: 'SURGERY',
    coveragePercent: 80,
    perVisitDeductibleAgorot: 10_000,
    annualCapAgorot: 1_000_000,
    waitingPeriodDays: 30,
    excludesPreexisting: true,
  };
  const start = new Date('2026-01-01T00:00:00Z');

  it('applies deductible then percentage', () => {
    const e = estimateCoverage({
      rule,
      amountAgorot: 310_000,
      membershipStart: start,
      visitDate: new Date('2026-06-01'),
    });
    expect(e).toMatchObject({ covered: true, planPaysAgorot: 240_000, ownerPaysAgorot: 70_000 });
    expect(e.notes).toContain('Pre-existing conditions are excluded');
  });

  it('respects the waiting period and the annual cap', () => {
    expect(
      estimateCoverage({ rule, amountAgorot: 100_000, membershipStart: start, visitDate: new Date('2026-01-15') }),
    ).toMatchObject({ covered: false, reason: expect.stringMatching(/2026-01-31/) });
    const capped = estimateCoverage({
      rule,
      amountAgorot: 2_000_000,
      membershipStart: start,
      visitDate: new Date('2026-06-01'),
      usedThisYearAgorot: 900_000,
    });
    expect(capped.planPaysAgorot).toBe(100_000);
    expect(capped.notes).toContain('Limited by the annual cap');
  });

  it('reports uncovered categories and visits below the deductible', () => {
    expect(
      estimateCoverage({
        rule: undefined,
        amountAgorot: 5000,
        membershipStart: start,
        visitDate: new Date('2026-06-01'),
      }),
    ).toMatchObject({ covered: false, ownerPaysAgorot: 5000 });
    expect(
      estimateCoverage({ rule, amountAgorot: 5000, membershipStart: start, visitDate: new Date('2026-06-01') }),
    ).toMatchObject({ covered: false, planPaysAgorot: 0 });
  });
});
