// Growth: clinic lead enrichment via Apollo.io. Isolated from the core domain:
// it imports no module code, core code imports none of it, and it is only
// mounted when GROWTH_APOLLO_ENABLED=true.
import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { ClinicLead } from '../../generated/prisma/client.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { ApolloError, type ApolloClient } from './client.js';

/** "https://www.Vet-Clinic.co.il/about" → "vet-clinic.co.il" */
export function normalizeDomain(input: string): string | null {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .split(/[/?#]/)[0]!
    .replace(/^www\./, '');
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ? host : null;
}

const LeadSchema = z
  .object({
    id: z.uuid(),
    domain: z.string(),
    name: z.string().nullable(),
    city: z.string().nullable(),
    source: z.string(),
    enrichment: z.record(z.string(), z.unknown()).nullable(),
    enrichedAt: Timestamp.nullable(),
    status: z.enum(['NEW', 'ENRICHED', 'CONTACTED', 'CONVERTED', 'OPTED_OUT']),
    notes: z.string().nullable(),
    clinicId: z.uuid().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'ClinicLead' });

const toDto = (l: ClinicLead) => ({
  id: l.id,
  domain: l.domain,
  name: l.name,
  city: l.city,
  source: l.source,
  enrichment: (l.enrichment as Record<string, unknown> | null) ?? null,
  enrichedAt: l.enrichedAt?.toISOString() ?? null,
  status: l.status,
  notes: l.notes,
  clinicId: l.clinicId,
  createdAt: l.createdAt.toISOString(),
});

export function registerGrowthRoutes(api: ApiRouter, { db }: Pick<Deps, 'db'>, apollo: ApolloClient) {
  const tags = ['growth (internal)'];
  const LeadParams = z.object({ leadId: z.uuid() });

  const find = async (id: string) => {
    const lead = await db.clinicLead.findUnique({ where: { id } });
    if (!lead) throw new AppError(404, 'not_found');
    return lead;
  };

  api.route({
    method: 'post',
    path: '/internal/growth/leads',
    tags,
    summary: 'Add a clinic lead by website domain',
    auth: 'admin',
    body: z.object({
      domain: z.string().min(3).max(300),
      name: z.string().trim().max(200).optional(),
      city: z.string().trim().max(100).optional(),
    }),
    status: 201,
    response: LeadSchema,
    errors: [409],
    handler: async ({ body }) => {
      const domain = normalizeDomain(body.domain);
      if (!domain) throw new AppError(400, 'validation_failed', 'Not a valid domain');
      try {
        return toDto(
          await db.clinicLead.create({
            data: { id: newId(), domain, name: body.name ?? null, city: body.city ?? null, source: 'manual' },
          }),
        );
      } catch (err) {
        if (violatedUniqueIndex(err) === 'ClinicLead_domain_key')
          throw new AppError(409, 'conflict', 'Lead already exists');
        throw err;
      }
    },
  });

  api.route({
    method: 'get',
    path: '/internal/growth/leads',
    tags,
    summary: 'List clinic leads',
    auth: 'admin',
    query: z.object({ status: z.enum(['NEW', 'ENRICHED', 'CONTACTED', 'CONVERTED', 'OPTED_OUT']).optional() }),
    status: 200,
    response: z.object({ items: z.array(LeadSchema) }),
    handler: async ({ query }) => ({
      items: (
        await db.clinicLead.findMany({
          where: query.status ? { status: query.status } : {},
          orderBy: { createdAt: 'desc' },
          take: 500,
        })
      ).map(toDto),
    }),
  });

  api.route({
    method: 'post',
    path: '/internal/growth/leads/:leadId/enrich',
    tags,
    summary: 'Enrich a lead with Apollo company data',
    description: 'Company-level fields only; no personal contact data is requested or stored.',
    auth: 'admin',
    params: LeadParams,
    status: 200,
    response: LeadSchema,
    errors: [404, 409, 502],
    handler: async ({ params }) => {
      const lead = await find(params.leadId);
      if (lead.status === 'OPTED_OUT') throw new AppError(409, 'conflict', 'This clinic opted out');
      let org;
      try {
        org = await apollo.enrichOrganization(lead.domain);
      } catch (err) {
        if (err instanceof ApolloError) throw new AppError(502, 'upstream_unavailable', err.message);
        throw err;
      }
      const updated = await db.clinicLead.update({
        where: { id: lead.id },
        data: {
          enrichment: org ? ({ ...org } as Record<string, string | number | null>) : undefined,
          enrichedAt: new Date(),
          name: lead.name ?? org?.name ?? null,
          city: lead.city ?? org?.city ?? null,
          source: org ? 'apollo' : lead.source,
          status: lead.status === 'NEW' && org ? 'ENRICHED' : lead.status,
        },
      });
      return toDto(updated);
    },
  });

  api.route({
    method: 'patch',
    path: '/internal/growth/leads/:leadId',
    tags,
    summary: 'Update a lead’s outreach status',
    description: 'OPTED_OUT is final: the lead is never enriched or contacted again.',
    auth: 'admin',
    params: LeadParams,
    body: z
      .object({
        status: z.enum(['NEW', 'ENRICHED', 'CONTACTED', 'CONVERTED', 'OPTED_OUT']).optional(),
        notes: z.string().max(2000).nullable().optional(),
        clinicId: z.uuid().nullable().optional(),
      })
      .refine((b) => Object.keys(b).length > 0, 'Nothing to update'),
    status: 200,
    response: LeadSchema,
    errors: [404, 409],
    handler: async ({ params, body }) => {
      const lead = await find(params.leadId);
      if (lead.status === 'OPTED_OUT' && body.status && body.status !== 'OPTED_OUT')
        throw new AppError(409, 'conflict', 'Opt-outs are final');
      return toDto(await db.clinicLead.update({ where: { id: lead.id }, data: body }));
    },
  });
}
