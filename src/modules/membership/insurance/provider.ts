/**
 * The boundary to a licensed insurance partner (flag F4). PetAuto models plans
 * and coverage rules for display and illustration; underwriting, binding,
 * policy administration and claim payouts happen at the partner, behind this
 * interface. Nothing here moves money.
 */
export interface InsuranceProvider {
  readonly code: string;

  /** Partner's price for a pet and plan, if it prices individually. */
  getQuote(input: {
    planCode: string;
    species: string;
    dateOfBirth: string | null;
  }): Promise<{ priceAgorot: number } | null>;

  /** Asks the partner to bind a policy. PENDING until the partner confirms (async). */
  requestBinding(input: {
    membershipId: string;
    planCode: string;
    petId: string;
    species: string;
    payerEmail: string;
  }): Promise<{
    status: 'PENDING' | 'BOUND';
    externalPolicyRef: string | null;
  }>;

  cancelPolicy(externalPolicyRef: string): Promise<void>;

  getPolicyStatus(externalPolicyRef: string): Promise<'PENDING' | 'ACTIVE' | 'CANCELLED' | 'UNKNOWN'>;

  /** Claims are filed with the partner; PetAuto never decides or pays them. */
  submitClaim(input: {
    externalPolicyRef: string;
    visitId: string;
    amountAgorot: number;
  }): Promise<{ claimRef: string }>;
}

export class InsuranceNotSupported extends Error {}

/** Default until a partner is signed: never binds, never claims. */
export function createNullInsuranceProvider(code = 'none'): InsuranceProvider {
  return {
    code,
    getQuote: async () => null,
    requestBinding: async () => ({ status: 'PENDING', externalPolicyRef: null }),
    cancelPolicy: async () => undefined,
    getPolicyStatus: async () => 'UNKNOWN',
    submitClaim: async () => {
      throw new InsuranceNotSupported('Claims are handled by the licensed insurance partner');
    },
  };
}

/** Resolves the provider behind a plan's partnerCode. Unknown codes fall back to the null provider. */
export function insuranceProviderFor(
  partnerCode: string | null,
  registry: Record<string, InsuranceProvider> = {},
): InsuranceProvider {
  return (partnerCode && registry[partnerCode]) || createNullInsuranceProvider(partnerCode ?? 'none');
}
