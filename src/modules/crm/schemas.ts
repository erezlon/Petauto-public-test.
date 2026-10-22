import { z } from 'zod';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';
import { VACCINE_CODES } from '../records/vaccines.js';

const DateOnly = z.iso.date().meta({ description: 'YYYY-MM-DD' });

export const TASK_KINDS = ['FOLLOW_UP', 'RECALL', 'CALL', 'OTHER'] as const;
export const TASK_STATUSES = ['OPEN', 'DONE'] as const;

export const ClinicIdParams = z.object({ clinicId: z.uuid() });
export const ClinicPetParams = ClinicIdParams.extend({ petId: z.uuid() });
export const NoteParams = ClinicPetParams.extend({ id: z.uuid() });
export const TaskParams = ClinicIdParams.extend({ id: z.uuid() });

const Person = z.object({ id: z.uuid(), firstName: z.string(), lastName: z.string() });
const PetRef = z.object({ id: z.uuid(), name: z.string(), species: z.string() });

export const NoteSchema = z
  .object({
    id: z.uuid(),
    body: z.string(),
    author: Person,
    pinned: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'ClinicNote', description: 'The clinic’s private note on a patient; owners never see these.' });

export const CreateNoteBody = z
  .object({ body: z.string().trim().min(1).max(4000), pinned: z.boolean().default(false) })
  .strict()
  .meta({ id: 'CreateClinicNoteRequest' });

export const UpdateNoteBody = z.object({ pinned: z.boolean() }).strict().meta({ id: 'UpdateClinicNoteRequest' });

export const TaskSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(TASK_KINDS),
    status: z.enum(TASK_STATUSES),
    title: z.string(),
    details: z.string().nullable(),
    dueAt: DateOnly.nullable(),
    doneAt: Timestamp.nullable(),
    pet: PetRef.nullable(),
    assignee: Person.nullable(),
    createdBy: Person,
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'ClinicTask' });

export const TasksQuery = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  assigneeId: z.uuid().optional(),
  petId: z.uuid().optional(),
  due: z
    .enum(['overdue', 'today', 'week'])
    .optional()
    .meta({ description: 'By due date in the clinic’s time zone; week = today through the next 7 days' }),
});

export const CreateTaskBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    details: z.string().trim().max(4000).optional(),
    kind: z.enum(TASK_KINDS).default('FOLLOW_UP'),
    dueAt: DateOnly.optional(),
    petId: z.uuid().optional().meta({ description: 'A patient of the clinic' }),
    assigneeId: z.uuid().optional().meta({ description: 'Must be staff of the clinic' }),
  })
  .strict()
  .meta({ id: 'CreateClinicTaskRequest' });

export const UpdateTaskBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    details: z.string().trim().max(4000).nullable(),
    kind: z.enum(TASK_KINDS),
    dueAt: DateOnly.nullable(),
    petId: z.uuid().nullable(),
    assigneeId: z.uuid().nullable(),
    status: z.enum(TASK_STATUSES),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'At least one field is required')
  .meta({ id: 'UpdateClinicTaskRequest', description: 'Setting status DONE records doneAt' });

export const RecallsQuery = z.object({
  days: z.coerce.number().int().min(0).max(365).default(30).meta({ description: 'Due within this many days' }),
});

export const RecallSchema = z
  .object({
    pet: PetRef.extend({ photoUrl: z.string().nullable() }),
    owner: z
      .object({
        id: z.uuid(),
        firstName: z.string(),
        lastName: z.string(),
        phone: z.string().nullable(),
        email: z.string(),
      })
      .nullable()
      .meta({ description: 'Null for pets held by an organization' }),
    vaccineCode: z.string(),
    vaccineName: LocalizedTextSchema,
    nextDueAt: Timestamp,
    overdue: z.boolean(),
    lastRecallAt: Timestamp.nullable().meta({ description: 'When the clinic last sent a recall for this vaccine' }),
  })
  .meta({ id: 'VaccineRecall' });

export const SendRecallBody = z
  .object({ petId: z.uuid(), vaccineCode: z.enum(VACCINE_CODES) })
  .strict()
  .meta({ id: 'SendRecallRequest' });

export const RecallSentSchema = z
  .object({ taskId: z.uuid(), petId: z.uuid(), vaccineCode: z.string(), nextDueAt: Timestamp, sentAt: Timestamp })
  .meta({ id: 'RecallSent' });

export const DashboardSchema = z
  .object({
    visitsToday: z.number().int(),
    visitsThisMonth: z.number().int(),
    patients: z.number().int(),
    vaccinesDue30d: z.number().int(),
    openTasks: z.number().int(),
    overdueTasks: z.number().int(),
    unpaidInvoices: z.object({ count: z.number().int(), totalAgorot: z.number().int() }),
    revenueThisMonthAgorot: z.number().int().meta({ description: 'Invoices paid this month' }),
    history: z
      .array(
        z
          .object({
            month: z
              .string()
              .regex(/^\d{4}-\d{2}$/)
              .meta({ description: 'YYYY-MM in the clinic’s time zone' }),
            visits: z.number().int().meta({ description: 'FINAL visits by visit date' }),
            newPatients: z.number().int().meta({ description: 'Pets first shared with the clinic that month' }),
            revenueAgorot: z.number().int().meta({ description: 'Invoices paid that month' }),
          })
          .meta({ id: 'ClinicMonthActivity' }),
      )
      .meta({ description: 'The last 6 calendar months, oldest first; months without activity are zeros' }),
    recentVisits: z.array(
      z.object({
        id: z.uuid(),
        visitedAt: Timestamp,
        pet: PetRef,
        vet: z.object({ firstName: z.string(), lastName: z.string() }),
        reason: z.string().nullable(),
      }),
    ),
    upcomingTasks: z.array(TaskSchema),
    recallsDue: z.array(RecallSchema),
  })
  .meta({ id: 'ClinicDashboard', description: '“Today” and “this month” follow the clinic’s time zone' });

export const AdminDashboardSchema = z
  .object({
    users: z.number().int(),
    newUsers7d: z.number().int(),
    pets: z.number().int(),
    clinics: z.object({ active: z.number().int(), total: z.number().int() }),
    vetsPendingReview: z.number().int(),
    reportsOpen: z.number().int().meta({ description: 'Reported posts/comments awaiting moderation' }),
    visits7d: z.number().int(),
    invoicesIssuedThisMonth: z.number().int(),
    revenueThisMonthAgorot: z.number().int(),
    triageNotes7d: z.number().int(),
  })
  .meta({ id: 'AdminDashboard', description: 'Platform-wide counts; “this month” is Israel time' });
