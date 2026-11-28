import { describe, expect, it } from 'vitest';
import { attributionSummary, markAttribution, readAttribution } from './board-attribution.js';

const agent = { type: 'agent', id: 'codex', sessionId: 'ses_1' } as const;

function element(id: string, customData?: unknown): { id: string; type: string; customData?: unknown } {
  return { id, type: 'rectangle', customData };
}

describe('markAttribution', () => {
  it('stamps every element without mutating the input array, elements, or customData', () => {
    const inputs = [element('a', { slidesOrder: 0 }), element('b')];
    const before = JSON.parse(JSON.stringify(inputs));

    const marked = markAttribution(inputs, agent, 1000);

    expect(marked).not.toBe(inputs);
    expect(marked[0]).not.toBe(inputs[0]);
    expect(inputs).toEqual(before);
    expect(marked[0]!.customData).toEqual({
      slidesOrder: 0,
      purlinAttribution: { actorType: 'agent', actorId: 'codex', sessionId: 'ses_1', createdAt: 1000 },
    });
    expect(readAttribution(marked[1])).toEqual({
      actorType: 'agent', actorId: 'codex', sessionId: 'ses_1', createdAt: 1000,
    });
  });

  it('preserves unrelated customData keys, including nested ones', () => {
    const marked = markAttribution(
      [element('a', { slidesOrder: 2, presenterNotes: 'hello', nested: { keep: true } })],
      { type: 'user', id: 'local' },
      42,
    );

    expect(marked[0]!.customData).toEqual({
      slidesOrder: 2,
      presenterNotes: 'hello',
      nested: { keep: true },
      purlinAttribution: { actorType: 'user', actorId: 'local', createdAt: 42 },
    });
  });

  it('caps label/body/id strings so customData stays small', () => {
    const huge = 'x'.repeat(5000);
    const marked = markAttribution(
      [element('a', { slidesOrder: 1 })],
      { type: 'agent', id: huge, sessionId: huge, label: huge, body: huge },
      7,
    );
    const customData = marked[0]!.customData as Record<string, unknown>;
    const attribution = customData.purlinAttribution as Record<string, unknown>;

    expect(JSON.stringify(attribution).length).toBeLessThan(500);
    expect(attribution).not.toHaveProperty('body');
    expect(attribution.label).toHaveLength(120);
    expect(attribution.sessionId).toHaveLength(120);
    expect(JSON.stringify(customData)).not.toContain(huge);
    expect(customData.slidesOrder).toBe(1);
  });

  it('falls back to the current time when no timestamp is supplied', () => {
    const before = Date.now();
    const marked = markAttribution([element('a')], { type: 'system', id: 'sync' });
    const after = Date.now();
    const createdAt = readAttribution(marked[0])!.createdAt;
    expect(createdAt).toBeGreaterThanOrEqual(before);
    expect(createdAt).toBeLessThanOrEqual(after);
  });
});

describe('readAttribution', () => {
  it('returns null for non-object elements and malformed customData', () => {
    expect(readAttribution(null)).toBeNull();
    expect(readAttribution('rectangle')).toBeNull();
    expect(readAttribution(42)).toBeNull();
    expect(readAttribution(element('a'))).toBeNull();
    expect(readAttribution(element('a', 'not-an-object'))).toBeNull();
    expect(readAttribution(element('a', []))).toBeNull();
    expect(readAttribution(element('a', { purlinAttribution: 'agent' }))).toBeNull();
    expect(readAttribution(element('a', { purlinAttribution: [1, 2] }))).toBeNull();
    expect(readAttribution(element('a', { purlinAttribution: null }))).toBeNull();
  });

  it('returns null when required attribution fields are missing or invalid', () => {
    expect(readAttribution(element('a', { purlinAttribution: { actorId: 'codex', createdAt: 1 } }))).toBeNull();
    expect(readAttribution(element('a', { purlinAttribution: { actorType: 'robot', actorId: 'x', createdAt: 1 } }))).toBeNull();
    expect(readAttribution(element('a', { purlinAttribution: { actorType: 'agent', createdAt: 1 } }))).toBeNull();
    expect(readAttribution(element('a', { purlinAttribution: { actorType: 'agent', actorId: 'x', createdAt: 'yesterday' } }))).toBeNull();
  });

  it('normalizes valid attribution and drops unrelated junk fields', () => {
    const value = readAttribution(element('a', {
      purlinAttribution: {
        actorType: 'agent', actorId: 'codex', sessionId: 'ses_1', createdAt: 12, label: 'Codex', junk: 'drop',
      },
    }));
    expect(value).toEqual({
      actorType: 'agent', actorId: 'codex', sessionId: 'ses_1', createdAt: 12, label: 'Codex',
    });
  });
});

describe('attributionSummary', () => {
  it('deduplicates by actor and counts elements, ignoring malformed entries', () => {
    const elements = [
      markAttribution([element('a'), element('b')], agent, 1),
      markAttribution([element('c')], { type: 'user', id: 'local' }, 2),
      [element('bad', { purlinAttribution: 'nope' }), element('plain')],
    ].flat();

    expect(attributionSummary(elements)).toEqual([
      'codex · agent · 2 elements',
      'local · user · 1 element',
    ]);
  });

  it('returns an empty list when nothing is attributed', () => {
    expect(attributionSummary([])).toEqual([]);
    expect(attributionSummary([element('a'), element('b', 'bad')])).toEqual([]);
  });

  it('keeps the display list short when many actors are present', () => {
    const elements = Array.from({ length: 9 }, (_, index) =>
      markAttribution([element(`e${index}`)], { type: 'agent', id: `bot${index}` }, index)[0]!);
    expect(attributionSummary(elements)).toHaveLength(6);
  });
});
