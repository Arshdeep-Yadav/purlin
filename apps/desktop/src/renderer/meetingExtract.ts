const HEADINGS = ['agenda', 'decisions', 'action items'];

/** Read the two actionable sections of a structured meeting note. */
export function extractMeetingNotes(notes: string): { decisions: string[]; actions: string[] } {
  const lines = String(notes ?? '').split(/\r?\n/);
  let section = '';
  const decisions: string[] = [];
  const actions: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const key = line.replace(/:$/, '').toLowerCase();
    if (HEADINGS.includes(key)) { section = key; continue; }
    if (section === 'decisions') decisions.push(line);
    else if (section === 'action items') actions.push(line);
  }
  return { decisions, actions };
}
