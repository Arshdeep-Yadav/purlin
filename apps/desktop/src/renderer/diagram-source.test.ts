import { describe, expect, it } from 'vitest';
import {
  STARTER_DIAGRAM_SOURCE,
  diagramLegend,
  isFlowchartSource,
  readDiagramSource,
  setDiagramSource,
} from './diagram-source.js';

const frame = (id: string, customData?: unknown) => ({ id, type: 'frame', customData });

describe('isFlowchartSource', () => {
  it('accepts flowchart and graph directives', () => {
    expect(isFlowchartSource('flowchart TD\n  A[Start] --> B{Done}')).toBe(true);
    expect(isFlowchartSource('graph LR\n  A --> B')).toBe(true);
    expect(isFlowchartSource('  FLOWCHART\n  A-->B  ')).toBe(true);
    expect(isFlowchartSource('%% note\nflowchart TB\nA-->B')).toBe(true);
  });

  it('rejects other Mermaid diagram types and arbitrary text', () => {
    expect(isFlowchartSource('sequenceDiagram\nA->>B: hi')).toBe(false);
    expect(isFlowchartSource('classDiagram\nclass A')).toBe(false);
    expect(isFlowchartSource('pie title X\n"A": 1')).toBe(false);
    expect(isFlowchartSource('gantt\ntask a : 1d')).toBe(false);
    expect(isFlowchartSource('erDiagram\nA ||--o{ B')).toBe(false);
    expect(isFlowchartSource('')).toBe(false);
    expect(isFlowchartSource('just some notes')).toBe(false);
    expect(isFlowchartSource('see flowchart TD\nA-->B')).toBe(false);
    expect(isFlowchartSource('flowchartXYZ TD\nA-->B')).toBe(false);
    expect(isFlowchartSource('flowchart TD nonsense\nA-->B')).toBe(false);
  });

  it('caps source length at 4000 characters', () => {
    const header = 'flowchart TD\n';
    expect(isFlowchartSource(`${header}${'a'.repeat(4000 - header.length)}`)).toBe(true);
    expect(isFlowchartSource(`${header}${'a'.repeat(4001 - header.length)}`)).toBe(false);
  });

  it('exposes a valid starter flowchart source', () => {
    expect(isFlowchartSource(STARTER_DIAGRAM_SOURCE)).toBe(true);
  });
});

describe('readDiagramSource', () => {
  it('returns a normalized source record for valid customData', () => {
    const value = readDiagramSource(frame('f', {
      purlinDiagram: { source: 'flowchart TD\nA-->B', updatedAt: 12, junk: 'drop' },
      purlinAttribution: { actorType: 'user', actorId: 'local', createdAt: 1 },
    }));
    expect(value).toEqual({ source: 'flowchart TD\nA-->B', updatedAt: 12 });
  });

  it('returns null for malformed elements and customData', () => {
    expect(readDiagramSource(null)).toBeNull();
    expect(readDiagramSource('frame')).toBeNull();
    expect(readDiagramSource(42)).toBeNull();
    expect(readDiagramSource([])).toBeNull();
    expect(readDiagramSource(frame('f'))).toBeNull();
    expect(readDiagramSource(frame('f', 'nope'))).toBeNull();
    expect(readDiagramSource(frame('f', []))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: 'flowchart TD' }))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: [] }))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: null }))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: { updatedAt: 12 } }))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: { source: 1, updatedAt: 12 } }))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: { source: 'flowchart TD', updatedAt: 'now' } }))).toBeNull();
    expect(readDiagramSource(frame('f', { purlinDiagram: { source: 'flowchart TD', updatedAt: Number.NaN } }))).toBeNull();
  });
});

describe('setDiagramSource', () => {
  it('attaches only to the matching frame without mutating inputs', () => {
    const inputs = [
      frame('a', { slidesOrder: 0, purlinAttribution: { actorType: 'user', actorId: 'local', createdAt: 1 } }),
      frame('b', { slidesOrder: 1 }),
    ];
    const before = JSON.parse(JSON.stringify(inputs));
    const source = 'flowchart TD\nA-->B';

    const next = setDiagramSource(inputs, 'a', source, 99);

    expect(next).not.toBe(inputs);
    expect(next[0]).not.toBe(inputs[0]);
    expect(next[1]).toBe(inputs[1]);
    expect(inputs).toEqual(before);
    expect(readDiagramSource(next[0])).toEqual({ source, updatedAt: 99 });
    expect(readDiagramSource(next[1])).toBeNull();
    expect(readDiagramSource(inputs[0])).toBeNull();
  });

  it('preserves existing customData keys including attribution', () => {
    const attribution = { actorType: 'agent', actorId: 'codex', createdAt: 7 };
    const next = setDiagramSource(
      [frame('f', { slidesOrder: 3, presenterNotes: 'keep me', nested: { keep: true }, purlinAttribution: attribution })],
      'f',
      'graph LR\nX-->Y',
      123,
    );

    expect(next[0]!.customData).toEqual({
      slidesOrder: 3,
      presenterNotes: 'keep me',
      nested: { keep: true },
      purlinAttribution: attribution,
      purlinDiagram: { source: 'graph LR\nX-->Y', updatedAt: 123 },
    });
  });

  it('tolerates malformed customData on the matching frame and ignores unknown ids', () => {
    const next = setDiagramSource([frame('f', 'bad'), frame('g')], 'f', 'flowchart TD\nA-->B', 5);
    expect(readDiagramSource(next[0])).toEqual({ source: 'flowchart TD\nA-->B', updatedAt: 5 });

    const inputs = [frame('f')];
    const untouched = setDiagramSource(inputs, 'missing', 'flowchart TD\nA-->B', 5);
    expect(untouched).not.toBe(inputs);
    expect(untouched[0]).toBe(inputs[0]);
    expect(readDiagramSource(untouched[0])).toBeNull();
  });

  it('stamps the current time when no timestamp is supplied', () => {
    const before = Date.now();
    const next = setDiagramSource([frame('f')], 'f', 'flowchart TD\nA-->B');
    const after = Date.now();
    expect(readDiagramSource(next[0])!.updatedAt).toBeGreaterThanOrEqual(before);
    expect(readDiagramSource(next[0])!.updatedAt).toBeLessThanOrEqual(after);
  });
});

describe('diagramLegend', () => {
  it('reports added, removed and changed nodes with deterministic ordering', () => {
    const before = 'flowchart TD\n  A[Start] --> B{Done}';
    const after = 'flowchart TD\n  A[Start] --> C{Done}';
    expect(diagramLegend(before, after)).toEqual(['+ C', '- B', '~ A']);
    expect(diagramLegend(after, before)).toEqual(['+ B', '- C', '~ A']);
  });

  it('sorts ids independently of source order and ignores labels, comments and directives', () => {
    const before = 'flowchart TD\n%% old note\nA[First label] --> X';
    const after = [
      'flowchart TD',
      '%% new note',
      'zeta[Z label] --> X',
      'beta[B label] --> X',
      'alpha[A label] --> X',
      'style X fill:#f9f',
      'classDef warn fill:#fff',
    ].join('\n');

    expect(diagramLegend(before, after)).toEqual(['+ alpha', '+ beta', '+ zeta', '- A', '~ X']);
  });

  it('handles empty and non-flowchart input without throwing', () => {
    expect(diagramLegend('', 'graph LR\n  A-->B\n  C-->D')).toEqual(['+ A', '+ B', '+ C', '+ D']);
    expect(diagramLegend('sequenceDiagram\nA->>B: hi', 'just text')).toEqual([]);
    expect(diagramLegend('', '')).toEqual([]);
  });

  it('caps the legend at 12 entries', () => {
    const ids = Array.from({ length: 20 }, (_, index) => `node${index}`);
    const legend = diagramLegend('', `flowchart TD\n${ids.map((id) => `${id}-->${ids[0]}`).join('\n')}`);
    expect(legend).toHaveLength(12);
    expect(legend).toEqual(ids.sort().slice(0, 12).map((id) => `+ ${id}`));
  });
});
