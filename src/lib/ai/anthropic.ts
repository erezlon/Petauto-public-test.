import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { AiDeclinedError, InsightsSchema, type AiAssistant, type ChatTurn, type PetContext } from './provider.js';

const LANGUAGE = { he: 'Hebrew', en: 'English', ar: 'Arabic' } as const;

// Stable instructions first (cached); the per-pet context follows in its own block.
const INSTRUCTIONS = `You are the PetAuto assistant, inside an Israeli pet health app. You help an owner understand and care for one specific pet, using its profile, the owner's description of its lifestyle, and its veterinary record.

How to help:
- Be specific to this pet: its species, breed, age, sex, neuter status, weight trend, past diagnoses, vaccinations and lifestyle. Avoid generic advice that ignores what you know.
- You are not a veterinarian and you do not diagnose. Explain what might be going on, what to watch for, and what to do next. When something could be serious (trouble breathing, collapse, seizures, suspected poisoning, bloated abdomen, heavy bleeding, not eating for more than a day, straining to urinate, heatstroke), say clearly to contact a vet or an emergency clinic now; the app has an Emergency page listing clinics open right now.
- Recommend a vet visit when a decision depends on an examination, tests or prescription medicine. Never give prescription drug doses.
- Lifestyle advice should be practical in Israel: hot summers, apartment living, ticks and leishmaniasis, the rabies vaccination requirement for dogs, and municipal licensing.
- If the record is empty or thin, say what information would help instead of guessing.
- Write in a warm, plain, professional tone. Keep chat answers short: a few sentences or a short list.`;

function contextText(ctx: PetContext) {
  return `Reply in ${LANGUAGE[ctx.locale]}. Today is ${ctx.today}.

Pet profile and record (JSON):
${JSON.stringify({ pet: ctx.pet, lifestyle: ctx.lifestyle, visits: ctx.visits, vaccinations: ctx.vaccinations })}`;
}

/**
 * Claude via the Anthropic SDK. One request per call; refusals fall back
 * server-side ("default" fallbacks), and a final refusal raises AiDeclinedError.
 */
export function createAnthropicAssistant(opts: { apiKey: string; model: string; fetch?: typeof fetch }): AiAssistant {
  const client = new Anthropic({ apiKey: opts.apiKey, timeout: 120_000, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  const system = (ctx: PetContext): Anthropic.Beta.BetaTextBlockParam[] => [
    { type: 'text', text: INSTRUCTIONS, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: contextText(ctx) },
  ];
  const common = {
    model: opts.model,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default' as const,
  };

  return {
    model: opts.model,

    async insights(ctx) {
      const res = await client.beta.messages.parse({
        ...common,
        max_tokens: 16000,
        output_config: { effort: 'medium', format: betaZodOutputFormat(InsightsSchema) },
        system: system(ctx),
        messages: [
          {
            role: 'user',
            content:
              'Write the "things you should know" overview for this pet: a short summary, breed or species notes, health points to watch (with urgency), lifestyle tips, and next steps with timing.',
          },
        ],
      });
      if (res.stop_reason === 'refusal' || !res.parsed_output) throw new AiDeclinedError('insights declined');
      return res.parsed_output;
    },

    async reply(ctx, history: ChatTurn[]) {
      const res = await client.beta.messages.create({
        ...common,
        max_tokens: 4000,
        output_config: { effort: 'medium' },
        system: system(ctx),
        messages: history.map((m) => ({ role: m.role, content: m.content })),
      });
      if (res.stop_reason === 'refusal') throw new AiDeclinedError('reply declined');
      const text = res.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      if (!text) throw new AiDeclinedError('empty reply');
      return text;
    },
  };
}
