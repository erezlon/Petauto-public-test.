import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import {
  BillingSettingsSchema,
  ClinicIdParams,
  CreateInvoiceBody,
  CreatePriceItemBody,
  InvoiceParams,
  InvoiceSchema,
  InvoiceSummarySchema,
  ListInvoicesQuery,
  MyInvoiceParams,
  MyInvoicesQuery,
  pageOf,
  PayInvoiceResponse,
  PriceItemParams,
  PriceItemSchema,
  PriceListQuery,
  RecordPaymentBody,
  UpdateBillingSettingsBody,
  UpdateInvoiceBody,
  UpdatePriceItemBody,
  VoidInvoiceBody,
} from './schemas.js';
import { createBillingService } from './service.js';

const HTML_NOTE = 'Returns a self-contained printable HTML document (text/html) in the request language.';

export function registerBillingRoutes(api: ApiRouter, deps: Deps) {
  const billing = createBillingService(deps);
  const tags = ['billing'];

  // ── Settings ──
  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/billing',
    tags,
    summary: 'Billing settings',
    description: 'Clinic staff. Created with defaults (18% VAT, auto-draft on visit, online payments) on first read.',
    auth: 'user',
    params: ClinicIdParams,
    status: 200,
    response: BillingSettingsSchema,
    errors: [403, 404],
    handler: ({ actor, params }) => billing.getSettings(actor, params.clinicId),
  });

  api.route({
    method: 'put',
    path: '/v1/clinics/:clinicId/billing',
    tags,
    summary: 'Update billing settings',
    description: 'Clinic admins only. Fields left out keep their value.',
    auth: 'user',
    params: ClinicIdParams,
    body: UpdateBillingSettingsBody,
    status: 200,
    response: BillingSettingsSchema,
    errors: [403, 404],
    handler: ({ actor, params, body }) => billing.updateSettings(actor, params.clinicId, body),
  });

  // ── Price list ──
  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/price-items',
    tags,
    summary: 'Price list',
    description: 'Active items by sortOrder; includeInactive=true adds retired ones.',
    auth: 'user',
    params: ClinicIdParams,
    query: PriceListQuery,
    status: 200,
    response: z.object({ items: z.array(PriceItemSchema) }),
    errors: [403, 404],
    handler: ({ actor, params, query, req }) =>
      billing.listPriceItems(actor, params.clinicId, query.includeInactive, req.ctx.locale),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/price-items',
    tags,
    summary: 'Add a price item',
    description:
      'Clinic admins. Codes are unique per clinic; EXAM and vaccine codes (RABIES, DHPP, …) drive auto-drafted invoices.',
    auth: 'user',
    params: ClinicIdParams,
    body: CreatePriceItemBody,
    status: 201,
    response: PriceItemSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) => billing.createPriceItem(actor, params.clinicId, body, req.ctx.locale),
  });

  api.route({
    method: 'patch',
    path: '/v1/clinics/:clinicId/price-items/:id',
    tags,
    summary: 'Update a price item',
    auth: 'user',
    params: PriceItemParams,
    body: UpdatePriceItemBody,
    status: 200,
    response: PriceItemSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      billing.updatePriceItem(actor, params.clinicId, params.id, body, req.ctx.locale),
  });

  api.route({
    method: 'delete',
    path: '/v1/clinics/:clinicId/price-items/:id',
    tags,
    summary: 'Retire a price item',
    description: 'Sets active=false; existing invoice lines keep their copy of the item.',
    auth: 'user',
    params: PriceItemParams,
    status: 204,
    errors: [403, 404],
    handler: ({ actor, params }) => billing.deactivatePriceItem(actor, params.clinicId, params.id),
  });

  // ── Clinic-side invoices ──
  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/invoices',
    tags,
    summary: 'Clinic invoices',
    description: 'Newest first, with pet and owner names and totals. Filter by status and pet.',
    auth: 'user',
    params: ClinicIdParams,
    query: ListInvoicesQuery,
    status: 200,
    response: pageOf(InvoiceSummarySchema),
    errors: [403, 404],
    handler: ({ actor, params, query }) => billing.list(actor, params.clinicId, query),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/invoices',
    tags,
    summary: 'Create a draft invoice',
    description:
      'Vets and clinic admins. Lines from a price item copy its name (in the request language), price and VAT rate; ' +
      'free lines need description and unitPriceAgorot. Prices include VAT; totals are computed server-side.',
    auth: 'user',
    params: ClinicIdParams,
    body: CreateInvoiceBody,
    status: 201,
    response: InvoiceSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) => billing.create(requestCtx(req, actor), params.clinicId, body),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/invoices/:id',
    tags,
    summary: 'One invoice',
    auth: 'user',
    params: InvoiceParams,
    status: 200,
    response: InvoiceSchema,
    errors: [403, 404],
    handler: ({ actor, params }) => billing.get(actor, params.clinicId, params.id),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/invoices/:id/html',
    tags,
    summary: 'Printable invoice',
    description: HTML_NOTE,
    auth: 'user',
    params: InvoiceParams,
    status: 200,
    errors: [403, 404],
    handler: async ({ actor, params, req, res }) => {
      const html = await billing.html(actor, params.clinicId, params.id, req.ctx.locale);
      res.status(200).type('html').send(html);
    },
  });

  api.route({
    method: 'patch',
    path: '/v1/clinics/:clinicId/invoices/:id',
    tags,
    summary: 'Edit a draft invoice',
    description: 'Drafts only. `lines` replaces all lines.',
    auth: 'user',
    params: InvoiceParams,
    body: UpdateInvoiceBody,
    status: 200,
    response: InvoiceSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) => billing.update(requestCtx(req, actor), params.clinicId, params.id, body),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/invoices/:id/issue',
    tags,
    summary: 'Issue an invoice',
    description: 'Assigns the next number of the clinic, sets the due date (default +14 days) and notifies the owner.',
    auth: 'user',
    params: InvoiceParams,
    status: 200,
    response: InvoiceSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, req }) => billing.issue(requestCtx(req, actor), params.clinicId, params.id),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/invoices/:id/payments',
    tags,
    summary: 'Record a payment at the desk',
    description: 'Marks an issued invoice paid (card at the desk, cash, bank transfer) and notifies the owner.',
    auth: 'user',
    params: InvoiceParams,
    body: RecordPaymentBody,
    status: 200,
    response: InvoiceSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      billing.recordPayment(requestCtx(req, actor), params.clinicId, params.id, body),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/invoices/:id/void',
    tags,
    summary: 'Void an invoice',
    description: 'Drafts and issued invoices; paid invoices cannot be voided. The reason is kept in the notes.',
    auth: 'user',
    params: InvoiceParams,
    body: VoidInvoiceBody,
    status: 200,
    response: InvoiceSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      billing.void(requestCtx(req, actor), params.clinicId, params.id, body.reason),
  });

  // ── Owner side ──
  api.route({
    method: 'get',
    path: '/v1/me/invoices',
    tags,
    summary: 'My invoices',
    description: 'Issued and paid invoices addressed to me, newest first.',
    auth: 'user',
    query: MyInvoicesQuery,
    status: 200,
    response: pageOf(InvoiceSummarySchema),
    handler: ({ actor, query }) => billing.myInvoices(actor, query),
  });

  api.route({
    method: 'get',
    path: '/v1/me/invoices/:id',
    tags,
    summary: 'One of my invoices',
    auth: 'user',
    params: MyInvoiceParams,
    status: 200,
    response: InvoiceSchema,
    errors: [404],
    handler: ({ actor, params }) => billing.myInvoice(actor, params.id),
  });

  api.route({
    method: 'get',
    path: '/v1/me/invoices/:id/html',
    tags,
    summary: 'Printable copy of my invoice',
    description: HTML_NOTE,
    auth: 'user',
    params: MyInvoiceParams,
    status: 200,
    errors: [404],
    handler: async ({ actor, params, req, res }) => {
      const html = await billing.myInvoiceHtml(actor, params.id, req.ctx.locale);
      res.status(200).type('html').send(html);
    },
  });

  api.route({
    method: 'post',
    path: '/v1/me/invoices/:id/pay',
    tags,
    summary: 'Pay an invoice online',
    description:
      'Creates a payment for an issued invoice when the clinic accepts online payments; returns the client secret for the payment sheet. ' +
      'In test mode (no real payment provider), complete it with `/test-pay`.',
    auth: 'user',
    params: MyInvoiceParams,
    status: 201,
    response: PayInvoiceResponse,
    errors: [404, 409],
    handler: ({ actor, params, req }) => billing.pay(actor, params.id, req.ctx.locale),
  });

  api.route({
    method: 'post',
    path: '/v1/me/invoices/:id/test-pay',
    tags,
    summary: 'Complete the payment without a card (test mode only)',
    description: 'Not found unless the server runs without a real payment provider.',
    auth: 'user',
    params: MyInvoiceParams,
    status: 200,
    response: InvoiceSchema,
    errors: [404, 409],
    handler: ({ actor, params }) => billing.testPay(actor, params.id),
  });
}
