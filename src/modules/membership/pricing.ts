// Pure membership maths: pricing, eligibility and the illustrative coverage
// estimate. No I/O, so every rule here is unit-tested.

export interface PricingRuleInput {
  planId: string | null; // null = applies to all plans
  fromCount: number;
  discountPercent: number;
}

export interface PriceQuote {
  /** 1-based position of this pet among the memberships the payer pays for. */
  position: number;
  basePriceAgorot: number;
  discountPercent: number;
  priceAgorot: number;
}

/**
 * Multi-pet discount (decision Q-S4): the Nth live membership a payer pays
 * for, owned or sponsored, gets the rule with the highest fromCount <= N.
 * A plan-specific rule beats a global one at the same fromCount. Rounded to
 * whole agorot. The price is fixed at enrollment.
 */
export function quotePrice(
  basePriceAgorot: number,
  position: number,
  planId: string,
  rules: PricingRuleInput[],
): PriceQuote {
  const applicable = rules
    .filter((r) => (r.planId === null || r.planId === planId) && r.fromCount <= position)
    .sort((a, b) => b.fromCount - a.fromCount || (a.planId === null ? 1 : 0) - (b.planId === null ? 1 : 0));
  const discountPercent = applicable[0]?.discountPercent ?? 0;
  return {
    position,
    basePriceAgorot,
    discountPercent,
    priceAgorot: Math.round((basePriceAgorot * (100 - discountPercent)) / 100),
  };
}

export interface EligibilityInput {
  plan: { active: boolean; species: string[]; maxEntryAgeMonths: number | null };
  pet: { species: string; dateOfBirth: Date | null };
  today: Date;
}

export function eligibility({
  plan,
  pet,
  today,
}: EligibilityInput): { eligible: true } | { eligible: false; reason: string } {
  if (!plan.active) return { eligible: false, reason: 'Plan is not open for enrollment' };
  if (plan.species.length > 0 && !plan.species.includes(pet.species))
    return { eligible: false, reason: `Plan does not cover ${pet.species}` };
  if (plan.maxEntryAgeMonths !== null) {
    if (!pet.dateOfBirth) return { eligible: false, reason: 'Date of birth is required for this plan' };
    const months =
      (today.getUTCFullYear() - pet.dateOfBirth.getUTCFullYear()) * 12 +
      (today.getUTCMonth() - pet.dateOfBirth.getUTCMonth()) -
      (today.getUTCDate() < pet.dateOfBirth.getUTCDate() ? 1 : 0);
    if (months > plan.maxEntryAgeMonths)
      return { eligible: false, reason: `Entry age is limited to ${plan.maxEntryAgeMonths} months` };
  }
  return { eligible: true };
}

export interface CoverageRuleInput {
  serviceCategory: string;
  coveragePercent: number;
  perVisitDeductibleAgorot: number;
  annualCapAgorot: number | null;
  waitingPeriodDays: number;
  excludesPreexisting: boolean;
}

export const COVERAGE_DISCLAIMER =
  'Illustrative estimate only, not a claim decision. Insurance coverage is provided by the licensed insurer under the policy terms.';

export interface CoverageEstimate {
  covered: boolean;
  reason: string | null;
  planPaysAgorot: number;
  ownerPaysAgorot: number;
  notes: string[];
}

/**
 * What a plan's rules would pay towards one visit. "usedThisYear" is the
 * amount already paid against the annual cap (0 until a partner reports claims).
 */
export function estimateCoverage(input: {
  rule: CoverageRuleInput | undefined;
  amountAgorot: number;
  membershipStart: Date;
  visitDate: Date;
  usedThisYearAgorot?: number;
}): CoverageEstimate {
  const { rule, amountAgorot } = input;
  const none = (reason: string): CoverageEstimate => ({
    covered: false,
    reason,
    planPaysAgorot: 0,
    ownerPaysAgorot: amountAgorot,
    notes: [],
  });
  if (!rule || rule.coveragePercent === 0) return none('This service category is not covered by the plan');
  const waitingEnds = new Date(input.membershipStart.getTime() + rule.waitingPeriodDays * 86_400_000);
  if (input.visitDate < waitingEnds)
    return none(`Waiting period: covered from ${waitingEnds.toISOString().slice(0, 10)}`);

  const notes: string[] = [];
  const afterDeductible = Math.max(0, amountAgorot - rule.perVisitDeductibleAgorot);
  if (rule.perVisitDeductibleAgorot > 0) notes.push(`Deductible of ${rule.perVisitDeductibleAgorot} agorot per visit`);
  let planPays = Math.round((afterDeductible * rule.coveragePercent) / 100);
  if (rule.annualCapAgorot !== null) {
    const remaining = Math.max(0, rule.annualCapAgorot - (input.usedThisYearAgorot ?? 0));
    if (planPays > remaining) notes.push('Limited by the annual cap');
    planPays = Math.min(planPays, remaining);
  }
  if (rule.excludesPreexisting) notes.push('Pre-existing conditions are excluded');
  return {
    covered: planPays > 0,
    reason: planPays > 0 ? null : 'Nothing payable after deductible/cap',
    planPaysAgorot: planPays,
    ownerPaysAgorot: amountAgorot - planPays,
    notes,
  };
}
