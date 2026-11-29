import { describe, expect, it } from 'vitest';
import { extractMeetingNotes } from './meetingExtract.js';

describe('meeting notes extraction', () => {
  it('splits the template into decisions and action items', () => {
    const result = extractMeetingNotes('Agenda\nrelease checks\n\nDecisions\nShip on Friday\nFreeze on Thursday\n\nAction items\nWrite notes\nPing Ada');
    expect(result.decisions).toEqual(['Ship on Friday', 'Freeze on Thursday']);
    expect(result.actions).toEqual(['Write notes', 'Ping Ada']);
  });

  it('ignores section headers and empty lines, and never invents work', () => {
    const result = extractMeetingNotes('Agenda\n\nDecisions\n\nAction items');
    expect(result).toEqual({ decisions: [], actions: [] });
    expect(extractMeetingNotes('')).toEqual({ decisions: [], actions: [] });
  });
});
