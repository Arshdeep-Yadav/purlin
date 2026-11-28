/** Durable, offline attribution stored inside Excalidraw element customData. */
export type ActorType = 'user' | 'agent' | 'system';

export type AttributionActor = {
  type: ActorType;
  id: string;
  sessionId?: string;
  label?: string;
  /** Body/text is intentionally never persisted in the attribution record. */
  body?: string;
  [key: string]: unknown;
};

export type PurlinAttribution = {
  actorType: ActorType;
  actorId: string;
  sessionId?: string;
  createdAt: number;
  label?: string;
};

export type AttributableElement = { customData?: unknown; [key: string]: unknown };

const MAX_FIELD = 120;
const MAX_SUMMARY_LINES = 6;
const ACTOR_TYPES = new Set<ActorType>(['user', 'agent', 'system']);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keep stored text small so scenes stay compact and serializable offline. */
function short(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.length <= MAX_FIELD) return value;
  return `${value.slice(0, MAX_FIELD - 1)}…`;
}

export function markAttribution<T extends AttributableElement>(
  elements: readonly T[],
  actor: AttributionActor,
  now: number = Date.now(),
): T[] {
  const attribution: PurlinAttribution = {
    actorType: ACTOR_TYPES.has(actor.type) ? actor.type : 'system',
    actorId: short(actor.id) ?? 'unknown',
    createdAt: Number.isFinite(now) ? now : Date.now(),
  };
  const sessionId = short(actor.sessionId);
  if (sessionId) attribution.sessionId = sessionId;
  const label = short(actor.label);
  if (label) attribution.label = label;

  return elements.map((element) => {
    const existing = isRecord(element?.customData) ? { ...element.customData } : {};
    return { ...element, customData: { ...existing, purlinAttribution: { ...attribution } } } as T;
  });
}

export function readAttribution(element: unknown): PurlinAttribution | null {
  if (!isRecord(element) || !isRecord(element.customData)) return null;
  const raw = element.customData.purlinAttribution;
  if (!isRecord(raw)) return null;
  if (!ACTOR_TYPES.has(raw.actorType as ActorType)) return null;
  if (typeof raw.actorId !== 'string' || raw.actorId.length === 0) return null;
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) return null;

  const value: PurlinAttribution = {
    actorType: raw.actorType as ActorType,
    actorId: raw.actorId,
    createdAt: raw.createdAt,
  };
  const sessionId = short(raw.sessionId);
  if (sessionId) value.sessionId = sessionId;
  const label = short(raw.label);
  if (label) value.label = label;
  return value;
}

/** Small, deduplicated display lines such as "codex · agent · 2 elements". */
export function attributionSummary(elements: readonly unknown[]): string[] {
  const counts = new Map<string, { actorType: ActorType; actorId: string; label?: string; count: number }>();
  for (const element of elements) {
    const value = readAttribution(element);
    if (!value) continue;
    const key = `${value.actorType}|${value.actorId}|${value.sessionId ?? ''}`;
    const found = counts.get(key);
    if (found) {
      found.count += 1;
    } else {
      counts.set(key, {
        actorType: value.actorType,
        actorId: value.actorId,
        ...(value.label ? { label: value.label } : {}),
        count: 1,
      });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.actorId.localeCompare(b.actorId) || a.actorType.localeCompare(b.actorType))
    .slice(0, MAX_SUMMARY_LINES)
    .map((entry) => {
      const who = short(entry.label ?? entry.actorId) ?? entry.actorId;
      return `${who} · ${entry.actorType} · ${entry.count} ${entry.count === 1 ? 'element' : 'elements'}`;
    });
}
