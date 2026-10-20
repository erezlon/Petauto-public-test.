import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { ApiRouter } from '../../openapi/route.js';
import { CurrencySchema } from '../users/schemas.js';

const SOURCE_URL = 'https://api.frankfurter.dev/v1/latest?base=ILS';
const FRESH_MS = 6 * 3600_000;

/**
 * Indicative exchange rates from shekels, for showing prices in a user's own
 * currency ("≈ €12"). Charges stay in ILS. Rates are the European Central
 * Bank's reference rates (about 30 currencies), via Frankfurter, cached for
 * six hours; other currencies get no rate and the app shows shekels only.
 */
export function registerFxRoutes(api: ApiRouter, deps: Deps) {
  const fetchFn = deps.fetch ?? fetch;
  let cache: { at: number; date: string; rates: Record<string, number> } | null = null;

  async function rates() {
    if (cache && Date.now() - cache.at < FRESH_MS) return cache;
    try {
      const res = await fetchFn(SOURCE_URL, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { date: string; rates: Record<string, number> };
      cache = { at: Date.now(), date: body.date, rates: { ...body.rates, ILS: 1 } };
    } catch (err) {
      deps.logger.warn({ err }, 'exchange rates unavailable');
      // Serve the last good rates, however old; without any, only ILS.
      if (!cache) return { at: 0, date: null, rates: { ILS: 1 } as Record<string, number> };
    }
    return cache;
  }

  api.route({
    method: 'get',
    path: '/v1/fx',
    tags: ['platform'],
    summary: 'Indicative rate from ILS to a currency',
    description: 'For display only; prices are charged in ILS. `rate` is null for currencies without a reference rate.',
    auth: 'public',
    query: z.object({ to: CurrencySchema }),
    status: 200,
    response: z
      .object({
        base: z.literal('ILS'),
        to: z.string(),
        rate: z.number().nullable().meta({ description: '1 ILS = rate × `to`' }),
        date: z.string().nullable().meta({ description: 'Reference date of the rate' }),
        source: z.string(),
      })
      .meta({ id: 'ExchangeRate' }),
    handler: async ({ query }) => {
      const r = await rates();
      return {
        base: 'ILS' as const,
        to: query.to,
        rate: r.rates[query.to] ?? null,
        date: r.date,
        source: 'European Central Bank reference rates (frankfurter.dev)',
      };
    },
  });
}
