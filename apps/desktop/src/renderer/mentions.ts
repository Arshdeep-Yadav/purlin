export interface MentionTarget {
  id: string;
  name: string;
}

const MAX_MENTIONS = 5;
const NOTE_LIMIT = 160;
const MENTION = /(^|\s)@([A-Za-z0-9][\w.-]*)/g;

/**
 * Resolve `@name` to workspace members. Names match the full display name or
 * its first word, case-insensitively. Emails and bare words are not mentions.
 * No network, no new chat surface — the caller routes matches to existing
 * review requests, which already appear in the recipient's Inbox.
 */
export function parseMentions(body: string, members: readonly MentionTarget[], selfId?: string): MentionTarget[] {
  if (typeof body !== 'string' || !body.trim() || !members?.length) return [];
  const byName = new Map<string, MentionTarget>();
  for (const member of members) {
    if (!member?.id || !member.name || member.id === selfId) continue;
    byName.set(member.name.trim().toLowerCase(), member);
    const first = member.name.trim().split(/\s+/)[0]?.toLowerCase();
    if (first) byName.set(first, member);
  }
  const found: MentionTarget[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(MENTION)) {
    const target = byName.get(match[2]!.toLowerCase());
    if (!target || seen.has(target.id)) continue;
    seen.add(target.id);
    found.push(target);
    if (found.length >= MAX_MENTIONS) break;
  }
  return found;
}

export function mentionNote(body: string): string {
  const text = typeof body === 'string' ? body.trim().slice(0, NOTE_LIMIT) : '';
  return `Mentioned in a comment: ${text}`;
}
