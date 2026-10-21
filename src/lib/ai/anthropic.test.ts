import { describe, expect, it } from 'vitest';
import { createAnthropicAssistant } from './anthropic.js';
import { AiDeclinedError, type PetContext } from './provider.js';

const ctx: PetContext = {
  locale: 'he',
  today: '2026-10-18',
  pet: {
    name: 'שוקו',
    species: 'DOG',
    breed: 'Canaan Dog',
    sex: 'MALE',
    neutered: true,
    dateOfBirth: '2019-05-01',
    dobIsEstimate: false,
  },
  lifestyle: { activity: 'HIGH' },
  visits: [],
  vaccinations: [{ name: 'RABIES', date: '2025-11-01', nextDue: '2026-11-01' }],
};

/** A fetch that records the request and answers with one canned Messages API response. */
function fakeFetch(content: unknown[], stopReason = 'end_turn') {
  const calls: { url: string; body: Record<string, unknown>; headers: Headers }[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) });
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content,
        stop_reason: stopReason,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  return { fn, calls };
}

describe('Anthropic assistant', () => {
  it('asks for structured insights with the pet context and parses them', async () => {
    const insights = {
      summary: 'Healthy, active dog.',
      breedNotes: ['Independent'],
      healthWatch: [{ title: 'Ticks', detail: 'Check after walks', urgency: 'routine' }],
      lifestyleTips: ['Walk early in summer'],
      nextSteps: [{ title: 'Rabies booster', when: 'November' }],
    };
    const f = fakeFetch([{ type: 'text', text: JSON.stringify(insights) }]);
    const ai = createAnthropicAssistant({ apiKey: 'test-key', model: 'claude-opus-5-5', fetch: f.fn });

    expect(await ai.insights(ctx)).toEqual(insights);
    const { url, body, headers } = f.calls[0]!;
    expect(url).toContain('/v1/messages');
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(body.thinking).toBeUndefined();
    const system = body.system as { text: string; cache_control?: unknown }[];
    expect(system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(system[1]!.text).toContain('Reply in Hebrew');
    expect(system[1]!.text).toContain('Canaan Dog');
  });

  it('returns chat text and reports refusals', async () => {
    const ok = fakeFetch([{ type: 'text', text: 'כ-60 דקות ביום.' }]);
    const ai = createAnthropicAssistant({ apiKey: 'k', model: 'claude-opus-5-5', fetch: ok.fn });
    expect(await ai.reply(ctx, [{ role: 'user', content: 'כמה לטייל?' }])).toBe('כ-60 דקות ביום.');
    expect(ok.calls[0]!.body.messages).toEqual([{ role: 'user', content: 'כמה לטייל?' }]);

    const refused = fakeFetch([], 'refusal');
    const ai2 = createAnthropicAssistant({ apiKey: 'k', model: 'claude-opus-5-5', fetch: refused.fn });
    await expect(ai2.reply(ctx, [{ role: 'user', content: 'x' }])).rejects.toBeInstanceOf(AiDeclinedError);
  });

  it('sends the triage case with photos as image blocks and parses the structured result', async () => {
    const result = {
      summary: 'Acute non-weight-bearing lameness of the right hind limb.',
      urgency: 'soon',
      urgencyReason: 'Painful but stable; no systemic signs.',
      differentials: [
        { name: 'Cranial cruciate ligament rupture', likelihood: 'high', why: 'Breed, age and positive drawer' },
        { name: 'Patellar luxation', likelihood: 'medium', why: 'Intermittent skipping gait' },
        { name: 'Hip dysplasia', likelihood: 'low', why: 'Age makes it less likely' },
      ],
      redFlags: ['Fever or swelling of the joint'],
      suggestedWorkup: ['Orthopaedic exam under sedation', 'Stifle radiographs'],
      questionsToAsk: ['Any trauma?'],
      imageFindings: ['Mild swelling of the right stifle'],
      notes: '',
    };
    const f = fakeFetch([{ type: 'text', text: JSON.stringify(result) }]);
    const ai = createAnthropicAssistant({ apiKey: 'k', model: 'claude-opus-5-5', fetch: f.fn });
    const out = await ai.triage({
      locale: 'en',
      context: ctx,
      description: 'Limping on the right hind leg since yesterday',
      images: [{ mediaType: 'image/jpeg', dataBase64: 'AAAA' }],
    });
    expect(out).toEqual(result);
    const { body } = f.calls[0]!;
    expect(body).toMatchObject({
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema' } },
    });
    const system = body.system as { text: string; cache_control?: unknown }[];
    expect(system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(system[0]!.text).toContain('licensed veterinarian');
    expect(system[1]!.text).toContain('Write in English');
    const content = (body.messages as { content: { type: string; source?: unknown; text?: string }[] }[])[0]!.content;
    expect(content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' },
    });
    expect(content[1]!.text).toContain('Limping on the right hind leg');

    const refused = fakeFetch([], 'refusal');
    const ai2 = createAnthropicAssistant({ apiKey: 'k', model: 'claude-opus-5-5', fetch: refused.fn });
    await expect(ai2.triage({ locale: 'he', context: ctx, description: 'x', images: [] })).rejects.toBeInstanceOf(
      AiDeclinedError,
    );
  });
});
