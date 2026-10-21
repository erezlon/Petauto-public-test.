import { z } from 'zod';
import type { Locale } from '../i18n/index.js';

/** What the assistant knows about a pet: profile, the owner's lifestyle answers, and the medical record. */
export interface PetContext {
  locale: Locale;
  today: string; // YYYY-MM-DD
  pet: {
    name: string;
    species: string;
    breed: string | null;
    sex: string;
    neutered: boolean | null;
    dateOfBirth: string | null;
    dobIsEstimate: boolean;
  };
  lifestyle: Record<string, unknown> | null;
  visits: {
    date: string;
    status: string;
    reason: string | null;
    diagnosis: string | null;
    treatment: string | null;
    notes: string | null;
    weightKg: number | null;
  }[];
  vaccinations: { name: string; date: string; nextDue: string | null }[];
}

export const InsightsSchema = z.object({
  summary: z.string().describe('Two or three sentences about this pet in particular'),
  breedNotes: z.array(z.string()).describe('What owners of this breed or species should know'),
  healthWatch: z.array(
    z.object({
      title: z.string(),
      detail: z.string(),
      urgency: z.enum(['routine', 'soon', 'urgent']),
    }),
  ),
  lifestyleTips: z.array(z.string()).describe('Concrete changes to exercise, diet, home or routine'),
  nextSteps: z.array(z.object({ title: z.string(), when: z.string() })),
});
export type Insights = z.infer<typeof InsightsSchema>;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export const TRIAGE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type TriageImageType = (typeof TRIAGE_IMAGE_TYPES)[number];

/** A vet's case description, with photos, for clinical decision support. */
export interface TriageInput {
  locale: Locale;
  context: PetContext;
  description: string;
  images: { mediaType: TriageImageType; dataBase64: string }[];
}

export const TRIAGE_URGENCIES = ['routine', 'soon', 'urgent', 'emergency'] as const;
export type TriageUrgency = (typeof TRIAGE_URGENCIES)[number];

export const TriageResultSchema = z
  .object({
    summary: z.string().describe('The case in two or three sentences, as a colleague would present it'),
    urgency: z.enum(TRIAGE_URGENCIES).describe('How soon the pet needs to be seen'),
    urgencyReason: z.string().describe('Why this urgency'),
    differentials: z
      .array(
        z.object({
          name: z.string(),
          likelihood: z.enum(['high', 'medium', 'low']),
          why: z.string().describe('The findings in the text or images that support or weaken it'),
        }),
      )
      .describe('Three to six differential diagnoses, most likely first'),
    redFlags: z.array(z.string()).describe('Findings that would make this an emergency; empty if none'),
    suggestedWorkup: z.array(z.string()).describe('Examinations, tests and imaging to consider'),
    questionsToAsk: z.array(z.string()).describe('What to ask the owner to narrow the differentials'),
    imageFindings: z
      .array(z.string())
      .describe('One entry per photo, in order: what is visible in it; or a single "no photo" entry'),
    notes: z.string().describe('Anything else relevant, including what is uncertain or missing'),
  })
  .meta({ id: 'TriageResult' });
export type TriageResult = z.infer<typeof TriageResultSchema>;

/** Thrown when the model declines (stop_reason "refusal"). */
export class AiDeclinedError extends Error {}

export interface AiAssistant {
  readonly model: string;
  insights(ctx: PetContext): Promise<Insights>;
  reply(ctx: PetContext, history: ChatTurn[]): Promise<string>;
  /** Clinical decision support for a licensed vet: differentials, urgency and next steps for a described case. */
  triage(input: TriageInput): Promise<TriageResult>;
}
