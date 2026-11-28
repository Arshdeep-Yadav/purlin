import { useState } from 'react';
import { ulid, type Command, type Issue, type Meeting } from '@purlin/core';
import { dateInputValue } from './Timeline';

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

  const create = () => {
    if (!title.trim() || !date) return;
    const startsAt = new Date(`${date}T${time || '00:00'}:00`).getTime();
    void run({
      type: 'meeting.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: {
        title: title.trim(), startsAt, endsAt: startsAt + Math.max(5, Math.min(480, duration)) * 60_000,
        issueId: issueId || null, notes: '',
      },
    });
    setTitle('');
  };

  return (
    <div className="meetings-view">
      <div className="page-head">
        <div><h1>Meetings</h1><p>Local events and notes. Nothing is written to an external calendar.</p></div>
        <span className="muted">{meetings.length} scheduled</span>
      </div>

      <form className="meeting-form" onSubmit={(event) => { event.preventDefault(); create(); }}>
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
      <div className="meeting-list">
        {meetings.map((meeting) => {
          const issue = meeting.issueId ? issues.find((item) => item.id === meeting.issueId) : undefined;
          const draft = notes[meeting.id] ?? meeting.notes;
          return (
            <article className="meeting-card" key={meeting.id} data-purlin-id={`meeting-${meeting.id}`}>
              <header>
                <strong>{meeting.title}</strong>
                <span className="muted">{new Date(meeting.startsAt).toLocaleString()} · {Math.round((meeting.endsAt - meeting.startsAt) / 60_000)} min</span>
                {issue && <button className="ghost" onClick={() => onOpenIssue(issue.id)}>{issue.identifier}</button>}
              </header>
              <label>Notes
                <textarea
                  value={draft}
                  onChange={(event) => setNotes((current) => ({ ...current, [meeting.id]: event.target.value }))}
                  onBlur={() => {
                    if (draft === meeting.notes) return;
                    void run({
                      type: 'meeting.note', commandId: ulid(), actor: { type: 'user', id: 'local' },
                      input: { id: meeting.id, notes: draft },
                    });
                  }}
                  placeholder="Agenda, decisions, follow-ups…"
                />
              </label>
            </article>
          );
        })}
      </div>
    </div>
  );
}
