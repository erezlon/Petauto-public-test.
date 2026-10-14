/**
 * Minimal Apollo.io client: organization (company) enrichment only. We
 * deliberately do not call people/contact endpoints (flag F7: personal data of
 * clinic staff and anti-spam rules).
 */
export interface ApolloOrganization {
  name: string | null;
  websiteUrl: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  estimatedEmployees: number | null;
  industry: string | null;
  linkedinUrl: string | null;
}

export interface ApolloClient {
  enrichOrganization(domain: string): Promise<ApolloOrganization | null>;
}

export class ApolloError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function createApolloClient(opts: {
  apiKey: string;
  baseUrl: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}): ApolloClient {
  const doFetch: FetchLike = opts.fetchImpl ?? (fetch as unknown as FetchLike);
  return {
    async enrichOrganization(domain) {
      const url = `${opts.baseUrl.replace(/\/$/, '')}/api/v1/organizations/enrich?domain=${encodeURIComponent(domain)}`;
      const res = await doFetch(url, {
        method: 'GET',
        headers: { 'x-api-key': opts.apiKey, 'Cache-Control': 'no-cache', Accept: 'application/json' },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
      if (res.status === 404) return null;
      // Never include the key or the raw body in errors (they reach logs).
      if (!res.ok)
        throw new ApolloError(
          res.status,
          res.status === 429 ? 'Apollo rate limit reached' : `Apollo request failed (${res.status})`,
        );
      const o = ((await res.json()) as { organization?: Record<string, unknown> | null }).organization;
      if (!o) return null;
      return {
        name: str(o.name),
        websiteUrl: str(o.website_url),
        phone: str((o.primary_phone as { number?: unknown } | undefined)?.number) ?? str(o.phone),
        city: str(o.city),
        country: str(o.country),
        estimatedEmployees: typeof o.estimated_num_employees === 'number' ? o.estimated_num_employees : null,
        industry: str(o.industry),
        linkedinUrl: str(o.linkedin_url),
      };
    },
  };
}
