export type ApprovalDiff = { before: string; after: string };

function show(value: unknown): string {
  if (value === undefined || value === null) return '—';
  return String(value).slice(0, 140);
}

/** Current field values versus a proposed patch, without touching a human approval. */
export function patchDiff<T extends object>(issue: T | undefined, patchJson: string): ApprovalDiff {
  try {
    const patch = JSON.parse(patchJson) as Record<string, unknown>;
    const fields = Object.entries(patch).filter(([key]) => key !== 'stateName');
    const current = issue as Record<string, unknown> | undefined;
    return {
      before: fields.map(([key]) => `${key}: ${show(current?.[key])}`).join(', '),
      after: fields.map(([key, value]) => `${key}: ${show(value)}`).join(', '),
    };
  } catch {
    return { before: '—', after: show(patchJson) };
  }
}
