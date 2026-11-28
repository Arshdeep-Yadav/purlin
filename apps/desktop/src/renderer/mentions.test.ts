import { describe, expect, it } from 'vitest';
import { mentionNote, parseMentions } from './mentions';

const members = [
  { id: 'u1', name: 'Ada Lovelace' },
  { id: 'u2', name: 'Grace Hopper' },
  { id: 'u3', name: 'Lin' },
];

describe('comment mentions', () => {
  it('resolves @name case-insensitively, including first names, and dedupes', () => {
    const found = parseMentions('@ada please check, @ADA again and @grace', members);
    expect(found.map((member) => member.id)).toEqual(['u1', 'u2']);
  });

  it('excludes the author and unknown names', () => {
    expect(parseMentions('@lin @nobody', members, 'u3').map((member) => member.id)).toEqual([]);
    expect(parseMentions('@nobody', members).map((member) => member.id)).toEqual([]);
  });

  it('does not treat email addresses or ordinary words as mentions', () => {
    expect(parseMentions('mail ada@example.com and hello@example.com', members)).toEqual([]);
    expect(parseMentions('plain text', members)).toEqual([]);
  });

  it('caps at five unique mentions', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, name: `Name${i}` }));
    const body = many.map((member) => `@${member.name}`).join(' ');
    expect(parseMentions(body, many)).toHaveLength(5);
  });

  it('builds a short note for the receiving inbox', () => {
    expect(mentionNote('please review this'.repeat(40))).toContain('Mentioned in a comment');
    expect(mentionNote('x'.repeat(400)).length).toBeLessThan(220);
  });
});
