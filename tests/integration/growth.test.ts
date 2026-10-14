import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ApolloError, createApolloClient, type ApolloClient } from '../../src/integrations/apollo/client.js';
import { normalizeDomain } from '../../src/integrations/apollo/routes.js';
import { registerAdmin, registerUser, useHarness } from '../helpers/harness.js';

let nextResult: Awaited<ReturnType<ApolloClient['enrichOrganization']>> | Error = null;
const calls: string[] = [];
const fakeApollo: ApolloClient = {
  async enrichOrganization(domain) {
    calls.push(domain);
    if (nextResult instanceof Error) throw nextResult;
    return nextResult;
  },
};

const h = useHarness({}, { apollo: fakeApollo });

describe('growth: clinic leads (isolated Apollo integration)', () => {
  it('adds, enriches and tracks a lead (admins only)', async () => {
    const admin = await registerAdmin(h);
    const user = await registerUser(h);
    expect((await request(h.app).get('/internal/growth/leads').set(user.auth)).status).toBe(403);

    const lead = await request(h.app)
      .post('/internal/growth/leads')
      .set(admin.auth)
      .send({ domain: 'https://www.Vet-Example.co.il/about' })
      .expect(201);
    expect(lead.body).toMatchObject({ domain: 'vet-example.co.il', status: 'NEW', source: 'manual' });
    expect(
      (await request(h.app).post('/internal/growth/leads').set(admin.auth).send({ domain: 'vet-example.co.il' }))
        .status,
    ).toBe(409);

    nextResult = {
      name: 'Vet Example',
      websiteUrl: 'https://vet-example.co.il',
      phone: '+97230000000',
      city: 'Haifa',
      country: 'Israel',
      estimatedEmployees: 12,
      industry: 'veterinary',
      linkedinUrl: null,
    };
    const enriched = await request(h.app)
      .post(`/internal/growth/leads/${lead.body.id}/enrich`)
      .set(admin.auth)
      .expect(200);
    expect(enriched.body).toMatchObject({
      status: 'ENRICHED',
      source: 'apollo',
      name: 'Vet Example',
      city: 'Haifa',
      enrichment: { estimatedEmployees: 12 },
    });
    expect(calls).toEqual(['vet-example.co.il']);

    await request(h.app)
      .patch(`/internal/growth/leads/${lead.body.id}`)
      .set(admin.auth)
      .send({ status: 'OPTED_OUT' })
      .expect(200);
    expect((await request(h.app).post(`/internal/growth/leads/${lead.body.id}/enrich`).set(admin.auth)).status).toBe(
      409,
    );
    expect(
      (
        await request(h.app)
          .patch(`/internal/growth/leads/${lead.body.id}`)
          .set(admin.auth)
          .send({ status: 'CONTACTED' })
      ).status,
    ).toBe(409);
  });

  it('is documented in OpenAPI when enabled', async () => {
    const spec = await request(h.app).get('/v1/openapi.json').expect(200);
    expect(Object.keys(spec.body.paths)).toEqual(
      expect.arrayContaining(['/internal/growth/leads', '/internal/growth/leads/{leadId}/enrich']),
    );
  });

  it('maps Apollo failures to 502 without leaking details', async () => {
    const admin = await registerAdmin(h);
    const lead = await request(h.app)
      .post('/internal/growth/leads')
      .set(admin.auth)
      .send({ domain: 'clinic.example' })
      .expect(201);
    nextResult = new ApolloError(429, 'Apollo rate limit reached');
    const res = await request(h.app).post(`/internal/growth/leads/${lead.body.id}/enrich`).set(admin.auth);
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('upstream_unavailable');
  });
});

describe('Apollo client', () => {
  it('calls the organization enrichment endpoint with the API key header and maps fields', async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const client = createApolloClient({
      apiKey: 'test-key',
      baseUrl: 'https://api.apollo.test/',
      fetchImpl: async (url, init) => {
        seen.push({ url, headers: init.headers });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            organization: {
              name: 'Clinic',
              city: 'Tel Aviv',
              estimated_num_employees: 8,
              primary_phone: { number: '+97235550000' },
            },
          }),
        };
      },
    });
    expect(await client.enrichOrganization('clinic.example')).toMatchObject({
      name: 'Clinic',
      city: 'Tel Aviv',
      estimatedEmployees: 8,
      phone: '+97235550000',
      linkedinUrl: null,
    });
    expect(seen[0]).toEqual({
      url: 'https://api.apollo.test/api/v1/organizations/enrich?domain=clinic.example',
      headers: expect.objectContaining({ 'x-api-key': 'test-key' }),
    });
  });

  it('returns null for unknown companies and throws ApolloError (without the key) otherwise', async () => {
    const make = (status: number) =>
      createApolloClient({
        apiKey: 'secret-key',
        baseUrl: 'https://x',
        fetchImpl: async () => ({ ok: false, status, json: async () => ({}) }),
      });
    expect(await make(404).enrichOrganization('a.example')).toBeNull();
    const err = await make(500)
      .enrichOrganization('a.example')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApolloError);
    expect(String((err as Error).message)).not.toContain('secret-key');
  });

  it('normalizes domains', () => {
    expect(normalizeDomain('HTTP://WWW.Clinic.co.il/path?q=1')).toBe('clinic.co.il');
    expect(normalizeDomain('not a domain')).toBeNull();
  });
});
