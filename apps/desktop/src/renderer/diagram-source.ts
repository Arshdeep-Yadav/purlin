import { isRecord } from './board-attribution';

/**
 * ponytail: flowchart/graph only — Miro's visual editor is flowchart-only too.
 * Upgrade path if a full Mermaid round-trip is ever needed: swap the regex-based
 * parse in `parseFlowchart` for the `mermaid` AST parser (shape ids + labels)
 * while keeping these helpers as the customData storage boundary.
 */
const MAX_SOURCE_LENGTH = 4000;
const MAX_LEGEND_ENTRIES = 12;

export const STARTER_DIAGRAM_SOURCE = 'flowchart TD\n  A[Start] --> B[Review]\n  B --> C[End]';

export type DiagramSource = { source: string; updatedAt: number };

type ParsedFlowchart = { ids: Set<string>; edges: Map<string, Set<string>> };

const SKIP_LINE = /^(?:flowchart|graph|subgraph|end|direction|style|classDef|class|linkStyle|click)\b/i;
const NODE_ID = /[A-Za-z0-9_][A-Za-z0-9_-]*/g;
const STOP_WORDS = new Set(['end', 'direction', 'default', 'TB', 'TD', 'BT', 'RL', 'LR']);

function sourceLines(source: string): string[] {
  return source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('%%'));
}

/** Accept only a Mermaid flowchart/graph directive, with an optional direction. */
export function isFlowchartSource(text: string): boolean {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_SOURCE_LENGTH) return false;
  const directive = sourceLines(text)[0];
  return directive !== undefined && /^(?:flowchart|graph)(?:\s+(?:TB|TD|BT|RL|LR))?$/i.test(directive);
}

/** Tolerant reader for the offline customData artifact. */
export function readDiagramSource(element: unknown): DiagramSource | null {
  if (!isRecord(element) || !isRecord(element.customData)) return null;
  const raw = element.customData.purlinDiagram;
  if (!isRecord(raw)) return null;
  if (typeof raw.source !== 'string' || typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) return null;
  return { source: raw.source, updatedAt: raw.updatedAt };
}

/** Immutably attach the source to one frame, preserving all other customData. */
export function setDiagramSource<T extends { customData?: unknown }>(
  elements: readonly T[],
  frameId: string,
  source: string,
  now: number = Date.now(),
): T[] {
  const updatedAt = Number.isFinite(now) ? now : Date.now();
  return elements.map((element) => {
    if (!isRecord(element) || (element as { id?: unknown }).id !== frameId) return element;
    const existing = isRecord(element.customData) ? { ...element.customData } : {};
    return { ...element, customData: { ...existing, purlinDiagram: { source, updatedAt } } } as T;
  });
}

function parseFlowchart(source: string): ParsedFlowchart {
  const ids = new Set<string>();
  const edges = new Map<string, Set<string>>();
  if (!isFlowchartSource(source)) return { ids, edges };

  for (const line of sourceLines(source)) {
    if (SKIP_LINE.test(line)) continue;
    // Drop label text, edge labels and quoted strings so only node ids remain.
    const cleaned = line
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\{[^}]*\}/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\|[^|]*\|/g, ' ')
      .replace(/"[^"]*"/g, ' ')
      .replace(/--[^>]*-->/g, ' ')
      .replace(/[\[\]{}()|]/g, ' ');
    const groups = cleaned
      .split(/-->|==>|-\.->|---|===>|~~~|~-~/)
      .map((segment) => (segment.match(NODE_ID) ?? []).filter((id) => !STOP_WORDS.has(id)));

    for (const group of groups) for (const id of group) ids.add(id);
    for (let index = 0; index + 1 < groups.length; index += 1) {
      for (const from of groups[index]!) {
        let targets = edges.get(from);
        if (!targets) { targets = new Set(); edges.set(from, targets); }
        for (const to of groups[index + 1]!) targets.add(to);
      }
    }
  }
  return { ids, edges };
}

function neighborhood(parsed: ParsedFlowchart, id: string): string {
  const outgoing = [...(parsed.edges.get(id) ?? [])].sort();
  const incoming: string[] = [];
  for (const [from, targets] of parsed.edges) if (targets.has(id)) incoming.push(from);
  return `${outgoing.join(',')}|${incoming.sort().join(',')}`;
}

/** Small Miro-style legend: `+ added`, `- removed`, `~ changed neighbours`. */
export function diagramLegend(before: string, after: string): string[] {
  const previous = parseFlowchart(before);
  const current = parseFlowchart(after);
  const byId = (a: string, b: string) => a.localeCompare(b);
  const added = [...current.ids].filter((id) => !previous.ids.has(id)).sort(byId);
  const removed = [...previous.ids].filter((id) => !current.ids.has(id)).sort(byId);
  const changed = [...previous.ids]
    .filter((id) => current.ids.has(id) && neighborhood(previous, id) !== neighborhood(current, id))
    .sort(byId);
  return [...added.map((id) => `+ ${id}`), ...removed.map((id) => `- ${id}`), ...changed.map((id) => `~ ${id}`)]
    .slice(0, MAX_LEGEND_ENTRIES);
}
