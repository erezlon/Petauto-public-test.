import { z } from 'zod';
import { CursorQuerySchema } from '../../lib/cursor.js';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';

export const ClinicIdParams = z.object({ clinicId: z.uuid() });
export const PriceItemParams = z.object({ clinicId: z.uuid(), id: z.uuid() });
export const InvoiceParams = z.object({ clinicId: z.uuid(), id: z.uuid() });
export const MyInvoiceParams = z.object({ id: z.uuid() });

export const INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'PAID', 'VOID'] as const;
export const InvoiceStatusSchema = z.enum(INVOICE_STATUSES).meta({ id: 'InvoiceStatus' });
export const PaymentMethodSchema = z
  .enum(['CARD_ONLINE', 'CARD_DESK', 'CASH', 'BANK_TRANSFER', 'OTHER'])
  .meta({ id: 'PaymentMethod' });
export const DeskPaymentMethodSchema = z.enum(['CARD_DESK', 'CASH', 'BANK_TRANSFER', 'OTHER']);

const DateOnly = z.iso.date().meta({ description: 'YYYY-MM-DD' });
const VatRate = z.number().int().min(0).max(5000).meta({ description: 'Basis points: 1800 = 18%' });
const Agorot = z.number().int().meta({ description: 'Agorot (₪ × 100), VAT included' });

// ───────────────────────────── Settings ─────────────────────────────────────

export const BillingSettingsSchema = z
  .object({
    clinicId: z.uuid(),
    legalName: z.string().nullable(),
    taxId: z.string().nullable(),
    invoicePrefix: z.string(),
    vatRateBps: VatRate,
    autoDraftOnVisit: z.boolean(),
    onlinePayments: z.boolean(),
    footerNote: z.string().nullable(),
    nextNumber: z.number().int(),
    updatedAt: Timestamp,
  })
  .meta({ id: 'BillingSettings' });

export const UpdateBillingSettingsBody = z
  .object({
    legalName: z.string().trim().min(1).max(200).nullable().optional(),
    taxId: z.string().trim().min(1).max(40).nullable().optional(),
    invoicePrefix: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{1,8}$/, 'Uppercase letters, digits and dashes (1–8)')
      .optional(),
    vatRateBps: VatRate.optional(),
    autoDraftOnVisit: z.boolean().optional(),
    onlinePayments: z.boolean().optional(),
    footerNote: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .meta({ id: 'UpdateBillingSettingsRequest' });

// ───────────────────────────── Price list ───────────────────────────────────

const Code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{2,24}$/, 'Uppercase code, 2–24 characters');

export const PriceItemSchema = z
  .object({
    id: z.uuid(),
    clinicId: z.uuid(),
    code: z.string(),
    name: LocalizedTextSchema,
    displayName: z.string().meta({ description: 'Name in the request locale' }),
    unitPriceAgorot: Agorot,
    vatRateBps: VatRate,
    active: z.boolean(),
    sortOrder: z.number().int(),
    updatedAt: Timestamp,
  })
  .meta({ id: 'PriceItem' });

export const CreatePriceItemBody = z
  .object({
    code: Code,
    name: LocalizedTextSchema,
    unitPriceAgorot: z.number().int().positive(),
    vatRateBps: VatRate.optional().meta({ description: 'Defaults to the clinic VAT rate' }),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .meta({ id: 'CreatePriceItemRequest' });

export const UpdatePriceItemBody = z
  .object({
    code: Code.optional(),
    name: LocalizedTextSchema.optional(),
    unitPriceAgorot: z.number().int().positive().optional(),
    vatRateBps: VatRate.optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .meta({ id: 'UpdatePriceItemRequest' });

export const PriceListQuery = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

// ───────────────────────────── Invoices ─────────────────────────────────────

export const InvoiceLineInput = z
  .object({
    priceItemId: z.uuid().optional(),
    description: z.string().trim().min(1).max(300).optional(),
    quantity: z.number().int().min(1).max(1000).default(1),
    unitPriceAgorot: z.number().int().min(0).optional(),
    vatRateBps: VatRate.optional(),
  })
  .strict()
  .refine((l) => l.priceItemId || (l.description && l.unitPriceAgorot !== undefined), {
    message: 'A line needs a priceItemId, or a description and a unitPriceAgorot',
  })
  .meta({ id: 'InvoiceLineInput' });

const InvoiceFields = {
  petId: z.uuid().nullable().optional(),
  ownerId: z.uuid().nullable().optional().meta({ description: 'Derived from the pet when petId is given' }),
  lines: z.array(InvoiceLineInput).max(100),
  notes: z.string().trim().max(2000).nullable().optional(),
  dueAt: DateOnly.nullable().optional(),
};

export const CreateInvoiceBody = z
  .object({ ...InvoiceFields, visitId: z.uuid().nullable().optional() })
  .strict()
  .meta({ id: 'CreateInvoiceRequest' });

export const UpdateInvoiceBody = z
  .object({ ...InvoiceFields, lines: InvoiceFields.lines.optional() })
  .strict()
  .meta({ id: 'UpdateInvoiceRequest' });

export const RecordPaymentBody = z
  .object({ method: DeskPaymentMethodSchema, reference: z.string().trim().max(100).optional() })
  .strict()
  .meta({ id: 'RecordInvoicePaymentRequest' });

export const VoidInvoiceBody = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .strict()
  .meta({ id: 'VoidInvoiceRequest' });

export const InvoiceLineSchema = z
  .object({
    id: z.uuid(),
    priceItemId: z.uuid().nullable(),
    description: z.string(),
    quantity: z.number().int(),
    unitPriceAgorot: Agorot,
    vatRateBps: VatRate,
    totalAgorot: Agorot,
  })
  .meta({ id: 'InvoiceLine' });

const InvoiceBase = {
  id: z.uuid(),
  clinicId: z.uuid(),
  clinicName: LocalizedTextSchema,
  number: z.number().int().nullable(),
  numberLabel: z.string().nullable().meta({ description: 'Prefix + number, e.g. INV-12; null while draft' }),
  status: InvoiceStatusSchema,
  currency: z.string(),
  petId: z.uuid().nullable(),
  petName: z.string().nullable(),
  ownerId: z.uuid().nullable(),
  ownerName: z.string().nullable(),
  visitId: z.uuid().nullable(),
  subtotalAgorot: Agorot,
  vatAgorot: Agorot,
  totalAgorot: Agorot,
  issuedAt: Timestamp.nullable(),
  dueAt: DateOnly.nullable(),
  paidAt: Timestamp.nullable(),
  paymentMethod: PaymentMethodSchema.nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
};

export const InvoiceSummarySchema = z.object(InvoiceBase).meta({ id: 'InvoiceSummary' });

export const InvoiceSchema = z
  .object({
    ...InvoiceBase,
    notes: z.string().nullable(),
    paymentId: z.string().nullable(),
    canPayOnline: z.boolean().meta({ description: 'ISSUED and the clinic accepts online payments' }),
    lines: z.array(InvoiceLineSchema),
    clinic: z.object({
      id: z.uuid(),
      name: LocalizedTextSchema,
      legalName: z.string().nullable(),
      taxId: z.string().nullable(),
      address: LocalizedTextSchema,
      phone: z.string(),
      footerNote: z.string().nullable(),
    }),
    pet: z.object({ id: z.uuid(), name: z.string(), species: z.string() }).nullable(),
    owner: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  })
  .meta({ id: 'Invoice' });

export const ListInvoicesQuery = z.object({
  status: InvoiceStatusSchema.optional(),
  petId: z.uuid().optional(),
  cursor: CursorQuerySchema,
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const MyInvoicesQuery = z.object({
  cursor: CursorQuerySchema,
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const PayInvoiceResponse = z
  .object({
    paymentId: z.string(),
    clientSecret: z.string().meta({ description: 'For the payment sheet' }),
    testMode: z.boolean().meta({ description: 'No real provider: complete with /test-pay' }),
  })
  .meta({ id: 'PayInvoiceResponse' });

export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable().meta({ description: 'Pass as cursor for the next page' }),
  });
