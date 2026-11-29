import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');
const source = () => fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/Meetings.tsx'), 'utf8');

describe('meeting notes and integration actions', () => {
  it('offers structured notes and dictation import', () => {
    expect(source()).toContain('Agenda\\n\\nDecisions\\n\\nAction items');
    expect(source()).toContain('data-purlin-id="meeting-notes-editor"');
    expect(source()).toContain('data-purlin-id="meeting-add-dictation"');
    expect(source()).toContain('Whisper Flow');
  });

  it('offers transcription and human-triggered sharing actions', () => {
    const text = source();
    for (const hook of ['meeting-transcribe', 'meeting-send-mail', 'meeting-send-chat', 'meeting-create-issue']) {
      expect(text).toContain(`data-purlin-id="${hook}"`);
    }
    expect(text).toContain("type: 'meeting.note'");
  });

  it('persists notes on blur before an external action', () => {
    const text = source();
    expect(text).toContain('onBlur={persistNotes}');
    expect(text).toContain('const act = async');
    expect(text).toContain('const saved = await persistNotes()');
    expect(text).toContain('data-purlin-id="meeting-issue-link"');
    expect(text).toContain('data-purlin-id="meeting-extract"');
    expect(text).toContain('extractMeetingNotes(activeNotes)');
    expect(text.indexOf('const act = async')).toBeLessThan(text.indexOf('integrationSendNotes'));
  });
});
