import { useRef, useState } from 'react';
import { ulid, type Command, type Issue, type Meeting } from '@purlin/core';
import { dateInputValue } from './Timeline';
import { extractMeetingNotes } from './meetingExtract.js';

const NOTES_TEMPLATE = 'Agenda\n\nDecisions\n\nAction items';

export function MeetingsView({ meetings, issues, run, onOpenIssue }: {
  meetings: Meeting[];
  issues: Issue[];
  run: (command: Command) => Promise<boolean>;
  onOpenIssue: (id: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(dateInputValue(Date.now()));
  const [time, setTime] = useState('10:00');
  const [duration, setDuration] = useState(30);
  const [issueId, setIssueId] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState('');
  const [dictation, setDictation] = useState('');
  const [audioPath, setAudioPath] = useState('');
  const [recipient, setRecipient] = useState('');
  const [message, setMessage] = useState('');
  const [issueUrl, setIssueUrl] = useState('');
  const lastPersisted = useRef<Record<string, string>>({});

  const activeId = selected && meetings.some((meeting) => meeting.id === selected)
    ? selected : meetings[0]?.id ?? '';
  const active = meetings.find((meeting) => meeting.id === activeId);
  const activeNotes = active ? notes[active.id] ?? active.notes : '';

  const setActiveNotes = (value: string) => {
    if (!active) return;
    setNotes((current) => ({ ...current, [active.id]: value }));
  };

  const persistNotes = async (): Promise<boolean> => {
    if (!active || activeNotes === active.notes || lastPersisted.current[active.id] === activeNotes) return true;
    const ok = await run({
      type: 'meeting.note', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: active.id, notes: activeNotes },
    });
    if (ok) lastPersisted.current[active.id] = activeNotes;
    return ok;
  };

  const create = async () => {
    if (!title.trim() || !date) return;
    const startsAt = new Date(`${date}T${time || '00:00'}:00`).getTime();
    const ok = await run({
      type: 'meeting.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: {
        title: title.trim(), startsAt, endsAt: startsAt + Math.max(5, Math.min(480, duration)) * 60_000,
        issueId: issueId || null, notes: '',
      },
    });
    if (!ok) { setMessage('Could not schedule this meeting. Nothing was saved.'); return; }
    setTitle('');
    setMessage('Meeting scheduled.');
  };

  const extract = async () => {
    if (!active) return;
    const saved = await persistNotes();
    if (!saved) { setMessage('Notes could not be saved locally. Extraction cancelled.'); return; }
    const { decisions, actions } = extractMeetingNotes(activeNotes);
    if (!decisions.length && !actions.length) {
      setMessage('Use the Decisions and Action items headings to mark items for extraction.');
      return;
    }
    const contextMd = `Meeting: ${active.title} · ${new Date(active.startsAt).toLocaleDateString()}`;
    let ok = true;
    for (const decision of decisions) {
      ok = await run({
        type: 'decision.log', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { title: decision.slice(0, 120), contextMd, decisionMd: decision, alternatives: [] },
      }) && ok;
    }
    for (const action of actions) {
      ok = await run({
        type: 'issue.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { title: action.slice(0, 200), description: contextMd },
      }) && ok;
    }
    setMessage(ok
      ? `Saved ${decisions.length} decision(s) and ${actions.length} issue(s) in this workspace.`
      : 'Some items could not be saved. Check the workspace and retry.');
  };

  const act = async (invoke: () => Promise<{ ok: boolean; message: string; url?: string }>) => {
    const saved = await persistNotes();
    if (!saved) { setMessage('Notes could not be saved locally. The action was cancelled.'); return; }
    try {
      const result = await invoke();
      setMessage(result.message);
      setIssueUrl(result.url ?? '');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
      setIssueUrl('');
    }
  };

  return (
    <div className="meetings-view">
      <div className="page-head">
        <div><h1>Meetings</h1><p>Local events and notes. Nothing is written to an external calendar.</p></div>
        <span className="muted">{meetings.length} scheduled</span>
      </div>

      <form className="meeting-form" onSubmit={(event) => { event.preventDefault(); void create(); }}>
        <label>Title<input data-purlin-id="meeting-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Sprint review" /></label>
        <label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label>Time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
        <label>Minutes<input type="number" min={5} max={480} value={duration} onChange={(event) => setDuration(Number(event.target.value))} /></label>
        <label>Issue<select value={issueId} onChange={(event) => setIssueId(event.target.value)}>
          <option value="">None</option>
          {issues.map((issue) => <option key={issue.id} value={issue.id}>{issue.identifier} · {issue.title}</option>)}
        </select></label>
        <button data-purlin-id="meeting-create" type="submit" disabled={!title.trim() || !date}>Schedule</button>
      </form>

      {meetings.length === 0 && <div className="empty"><p>No meetings scheduled. Add one above, or ask the Guide.</p></div>}

      {active && (
        <section className="meeting-notes" data-purlin-id="meeting-notes-panel">
          <div className="page-head">
            <div><h2>Meeting notes · {active.title}</h2><p className="field-hint">Agenda, decisions and action items stay in this workspace. Integrations are opt-in from Settings.</p></div>
            <button className="ghost" onClick={() => {
              if (activeNotes.trim()) { setMessage('Notes already exist — the template only fills an empty note.'); return; }
              setActiveNotes(NOTES_TEMPLATE);
            }}>Structure notes</button>
            <button data-purlin-id="meeting-extract" onClick={() => void extract()}>Extract to workspace</button>
          </div>
          <label>Notes
            <textarea
              data-purlin-id="meeting-notes-editor"
              value={activeNotes}
              onChange={(event) => setActiveNotes(event.target.value)}
              onBlur={persistNotes}
              placeholder="Agenda, decisions, follow-ups…"
            />
          </label>
          <div className="meeting-dictation">
            <label>Dictation text
              <textarea value={dictation} onChange={(event) => setDictation(event.target.value)} placeholder="Paste text dictated in Whisper Flow…" />
            </label>
            <button className="ghost" data-purlin-id="meeting-add-dictation" disabled={!dictation.trim()} onClick={() => {
              setActiveNotes(`${activeNotes}${activeNotes && !activeNotes.endsWith('\n') ? '\n' : ''}${dictation.trim()}`);
              setDictation('');
            }}>Add dictation</button>
          </div>
          <div className="meeting-transcribe">
            <label>Audio file path
              <input value={audioPath} onChange={(event) => setAudioPath(event.target.value)} placeholder="C:\\recordings\\standup.wav" />
            </label>
            <button className="ghost" data-purlin-id="meeting-transcribe" disabled={!audioPath.trim()} onClick={() => void act(() => window.purlin.integrationTranscribe(audioPath))}>Transcribe</button>
          </div>
          <div className="meeting-share">
            <label>Recipient
              <input value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="team@example.com" />
            </label>
            <button data-purlin-id="meeting-send-mail" onClick={() => void act(() => window.purlin.integrationSendNotes(active.id, recipient, 'mail'))}>Send by mail</button>
            <button className="ghost" data-purlin-id="meeting-send-chat" onClick={() => void act(() => window.purlin.integrationSendNotes(active.id, recipient, 'chat'))}>Post to chat</button>
            <button className="ghost" data-purlin-id="meeting-create-issue" onClick={() => void act(() => window.purlin.integrationCreateIssue(active.id))}>Create GitHub issue</button>
          </div>
          {message && <p className="field-hint" role="status" aria-live="polite">{message}</p>}
          {issueUrl && <a data-purlin-id="meeting-issue-link" href={issueUrl} target="_blank" rel="noreferrer">{issueUrl}</a>}
        </section>
      )}

      <div className="meeting-list">
        {meetings.map((meeting) => {
          const issue = meeting.issueId ? issues.find((item) => item.id === meeting.issueId) : undefined;
          return (
            <article className="meeting-card" key={meeting.id} data-purlin-id={`meeting-${meeting.id}`}>
              <header>
                <button className="ghost" onClick={() => setSelected(meeting.id)}>{meeting.title}</button>
                <span className="muted">{new Date(meeting.startsAt).toLocaleString()} · {Math.round((meeting.endsAt - meeting.startsAt) / 60_000)} min</span>
                {issue && <button className="ghost" onClick={() => onOpenIssue(issue.id)}>{issue.identifier}</button>}
              </header>
            </article>
          );
        })}
      </div>
    </div>
  );
}
