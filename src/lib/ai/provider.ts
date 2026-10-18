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

/** Thrown when the model declines (stop_reason "refusal"). */
export class AiDeclinedError extends Error {}

export interface AiAssistant {
  readonly model: string;
  insights(ctx: PetContext): Promise<Insights>;
  reply(ctx: PetContext, history: ChatTurn[]): Promise<string>;
}
