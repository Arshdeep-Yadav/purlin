import { useEffect, useRef, useState } from 'react';
import { A2uiSurface } from '@a2ui/react';
import type { ReactCatalogComponent } from '@a2ui/react';
import type { SurfaceModel } from '@a2ui/web_core';
import type { Issue } from '@purlin/core';
import type { AiStatus, Member, Profile } from '../shared';
import { createGuideProcessor, deleteSurfaceMessages, meetingMessages, pollMessages, reviewMessages } from './a2ui';
import { DevNotice } from './DevNotice.js';
import { findGuideAnswer, GUIDE, GUIDE_SUGGESTIONS, guideExcerpt, type GuideAnswer, type GuideDestination } from './guide';
import { clearChatState, nextMessageId } from './assistantState';
import { describeProposal, planToolAction, requiresSecondConfirm, TOOL_CATALOG_TEXT, type PlannedAction } from './manageTools';
import { guideAction, type GuideActionProposal } from '../../../../packages/ai/src/guideAction.js';

type Message = {
  id: number;
  role: 'user' | 'guide';
  text: string;
  answer?: GuideAnswer;
  refined?: string;
  refineError?: string;
  toolName?: string;
  planned?: PlannedAction | null;
  before?: Record<string, unknown>;
  applied?: boolean;
};

type SurfacedIds = { pollId?: string; reviewId?: string; meetingId?: string };

const STORAGE_KEY = 'purlin.assistant.messages.v1';

function loadMessages(): Message[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const saved = JSON.parse(raw) as Array<Omit<Message, 'answer'> & { answerId?: string }>;
    return saved.map((item) => ({
      ...item,
      answer: item.answerId ? GUIDE.find((entry) => entry.id === item.answerId) : undefined,
    }));
  } catch {
    return [];
  }
}

/** Snapshot the fields a patch will overwrite so the proposal card can show from/to. */
function captureBefore(planned: PlannedAction | null, issues: Issue[]): Record<string, unknown> | undefined {
  const command = planned?.command;
  if (!command || command.type !== 'issue.update') return undefined;
  const current = issues.find((issue) => issue.id === (command.input as { id?: string }).id);
  return current ? { ...current } as Record<string, unknown> : undefined;
}

const VIEW_LABELS: Record<GuideDestination, string> = {
  issues: 'Issues', kanban: 'Board', timeline: 'Timeline', decisions: 'Decisions',
  boards: 'Whiteboards', queue: 'Decision queue', agents: 'Agents', settings: 'Settings', meetings: 'Meetings', profile: 'Profile',
};

export function AssistantView({ prefill, onNavigate, issues, members, contextText, onManageAction, onEgress }: {
  prefill?: string;
  onNavigate: (view: GuideDestination) => void;
  issues: Issue[];
  members: Member[];
  contextText: string;
  onManageAction: (action: PlannedAction) => void;
  onEgress: (active: boolean) => void;
}) {
  const [input, setInput] = useState(prefill ?? '');
  const [manage, setManage] = useState(false);
  const [messages, setMessages] = useState<Message[]>(loadMessages);
  const [provider, setProvider] = useState<AiStatus | null>(null);
  const [refine, setRefine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmTool, setConfirmTool] = useState<number | null>(null);
  const nextId = useRef(nextMessageId(messages));
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const surfacedRef = useRef<Map<string, SurfacedIds>>(new Map());
  const generationRef = useRef(0);
  const issuesRef = useRef(issues);
  issuesRef.current = issues;
  const membersRef = useRef(members);
  membersRef.current = members;
  const [processor] = useState(() => createGuideProcessor((action) => {
    const surfaced = surfacedRef.current.get(action.surfaceId);
    // A card whose surface is no longer attested (e.g. after Clear chat) is inert.
    if (!surfaced) return;
    const proposal: GuideActionProposal | null = guideAction(
      { name: action.name, context: action.context },
      { source: 'a2ui-card', surfaced },
    );
    if (!proposal) return;
    // The explicit card click grants a bounded (tier 2) proposal; nothing is written until the human approves it.
    const planned = planToolAction(proposal.tool, proposal.arguments, issuesRef.current, membersRef.current, 2);
    if (!planned) return;
    const id = nextId.current++;
    setMessages((current) => [...current, {
      id, role: 'guide', text: `Proposed: ${proposal.summary}`,
      toolName: proposal.tool, planned, before: captureBefore(planned, issuesRef.current),
    }]);
  }));
  const [surfaces, setSurfaces] = useState<Array<SurfaceModel<ReactCatalogComponent>>>(() => Array.from(processor.model.surfacesMap.values()));

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    try {
      const saved = messages.map((message) => ({ ...message, answerId: message.answer?.id }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch { /* storage is optional; the conversation still works in memory */ }
  }, [messages]);
  useEffect(() => {
    void Promise.all([
      window.purlin.aiStatus(), window.purlin.aiSettings(), window.purlin.profile(),
    ]).then(([statuses, settings, profile]: [AiStatus[], { localOnly: boolean }, Profile]) => {
      const preferred = profile?.providerId ?? (settings.localOnly ? 'ollama' : 'openai');
      const chosen = statuses.find((status) => status.id === preferred && status.configured)
        ?? statuses.find((status) => status.kind === 'local' && status.configured)
        ?? statuses[0] ?? null;
      setProvider(chosen);
    }).catch(() => setProvider(null));
  }, []);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [messages, surfaces]);
  useEffect(() => {
    const sync = () => setSurfaces(Array.from(processor.model.surfacesMap.values()));
    const created = processor.onSurfaceCreated(sync);
    const deleted = processor.onSurfaceDeleted(sync);
    return () => { created.unsubscribe(); deleted.unsubscribe(); };
  }, [processor]);

  const showSurfaces = async (answer: GuideAnswer, messageId: number) => {
    const generation = generationRef.current;
    try {
      const [polls, reviews, meetings] = await Promise.all([
        window.purlin.polls(), window.purlin.reviews(), window.purlin.meetings(),
      ]);
      // Clear chat may have happened while the data was in flight.
      if (generation !== generationRef.current) return;
      const id = `guide_${messageId}`;
      if (answer.id === 'polls' && polls[0]) {
        surfacedRef.current.set(id, { pollId: polls[0].id });
        processor.processMessages(pollMessages(id, polls[0]));
      }
      if (answer.id === 'reviews' && reviews[0]) {
        surfacedRef.current.set(id, { reviewId: reviews[0].id });
        const issue = reviews[0].issueId;
        processor.processMessages(reviewMessages(id, reviews[0], issue));
      }
      if (answer.id === 'meetings' && meetings[0]) {
        surfacedRef.current.set(id, { meetingId: meetings[0].id });
        processor.processMessages(meetingMessages(id, meetings[0]));
      }
    } catch { /* cards are optional; the answer text still stands */ }
  };

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    const userId = nextId.current++;
    const assistantId = nextId.current++;
    setMessages((current) => [...current, { id: userId, role: 'user', text }]);
    setInput('');

    if (manage) {
      setBusy(true);
      try {
        const result = await window.purlin.aiPropose('manageWithTools', [
          // Main reclassifies every ref; these labels are placeholders, not policy.
          { type: 'help', id: 'tool_catalog', text: TOOL_CATALOG_TEXT, sensitivity: 'S0' },
          { type: 'help', id: 'workspace', text: contextText, sensitivity: 'S0' },
          { type: 'help', id: 'request', text, sensitivity: 'S0' },
        ]);
        if ('ok' in result) {
          // A rejected call never turns into a locally invented proposal.
          setMessages((current) => [...current, {
            id: assistantId, role: 'guide',
            text: `Model unavailable (${result.message}). Try “create issue called …”, “schedule meeting …”, “open timeline”, “sync now” or “lock workspace”. No action was proposed.`,
          }]);
          return;
        }
        if (result.egress) onEgress(true);
        const proposal = result.proposal as { kind?: string; tool?: string; arguments?: Record<string, unknown>; answer?: string } | null;
        if (proposal?.kind === 'tool_call' && proposal.tool && proposal.arguments) {
          const planned = planToolAction(proposal.tool, proposal.arguments, issues, members, 2);
          setMessages((current) => [...current, {
            id: assistantId, role: 'guide',
            text: planned ? `Proposed: ${planned.summary}` : `I could not map “${proposal.tool}” to a safe Purlin action.`,
            toolName: proposal.tool,
            planned: planned ?? null,
            before: captureBefore(planned, issues),
          }]);
        } else {
          setMessages((current) => [...current, {
            id: assistantId, role: 'guide', text: proposal?.answer || result.text || 'No safe action was proposed.',
          }]);
        }
      } catch (error) {
        setMessages((current) => [...current, {
          id: assistantId, role: 'guide',
          text: `Model unavailable (${error instanceof Error ? error.message : String(error)}). No action was proposed.`,
        }]);
      } finally {
        setBusy(false);
        onEgress(false);
      }
      return;
    }

    const answer = findGuideAnswer(text);
    const guideMessage: Message = {
      id: assistantId,
      role: 'guide',
      text: answer?.answer ?? 'I do not have a guide entry for that yet. Try one of the suggested questions below.',
      answer: answer ?? undefined,
    };
    setMessages((current) => [...current, guideMessage]);
    if (answer && ['polls', 'reviews', 'meetings'].includes(answer.id)) void showSurfaces(answer, guideMessage.id);
    if (!answer || !refine) return;

    setBusy(true);
    try {
      const result = await window.purlin.aiPropose('answerGuideQuestion', [{
        type: 'help', id: answer.id, text: guideExcerpt(answer), sensitivity: 'S0',
      }]);
      setMessages((current) => current.map((message) => {
        if (message.id !== assistantId) return message;
        if ('ok' in result) return { ...message, refineError: result.message };
        return { ...message, refined: result.text };
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Local model unavailable.';
      setMessages((current) => current.map((entry) => entry.id === assistantId ? { ...entry, refineError: message } : entry));
    } finally {
      setBusy(false);
      onEgress(false);
    }
  };

  const clearChat = () => {
    generationRef.current += 1;
    const surfaceIds = Array.from(processor.model.surfacesMap.keys());
    const cleared = clearChatState(messages, surfaces);
    surfacedRef.current.clear();
    processor.processMessages(deleteSurfaceMessages(surfaceIds));
    setMessages(cleared.messages);
    setSurfaces(cleared.surfaces);
  };

  return (
    <div className="assistant-view" data-purlin-id="assistant-view">
      <div className="page-head">
        <div>
          <h1>{manage ? 'Agent chat' : 'Guide'}</h1>
          <p>
            {manage
              ? <><span>Ask the model to manage Purlin. Every change is a proposal until you approve it.</span><DevNotice area="ai" /></>
              : 'Ask how to do something in Purlin. Answers come from this product, not from the internet.'}
          </p>
        </div>
        <div className="assistant-status">
          <span className="pill" data-purlin-id="assistant-provider">
            {provider ? `${provider.label} · ${provider.kind}${provider.configured ? '' : ' · not ready'}` : 'No provider configured'}
          </span>
          {messages.length > 0 && (
            <button className="ghost" data-purlin-id="assistant-clear" onClick={clearChat}>Clear chat</button>
          )}
        </div>
      </div>

      <div className="assistant-log" ref={logRef} role="log" aria-live="polite" aria-label="Guide conversation">
        {messages.length === 0 && (
          <div className="assistant-welcome">
            <svg width="28" height="28" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-9" /></svg>
            <h2>What would you like to do?</h2>
            <p>Short questions work best. I can point you to the right view and explain the steps.</p>
            <div className="assistant-suggestions">
              {GUIDE_SUGGESTIONS.map((suggestion) => (
                <button className="ghost" key={suggestion} onClick={() => void ask(suggestion)}>{suggestion}</button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => {
          const description = message.planned && !message.applied
            ? describeProposal(message.planned.command ?? message.planned, message.before)
            : null;
          const fresh = message.id === messages.at(-1)?.id;
          return (
            <div className={`assistant-message ${message.role}`} key={message.id}>
              <div className="assistant-who">{message.role === 'user' ? 'You' : 'Purlin guide'}</div>
              <div className={`assistant-bubble ${fresh ? 'fresh' : ''}`}>{message.text}</div>
              {message.answer?.steps && (
                <ol className="assistant-steps">
                  {message.answer.steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
              )}
              {message.refined && (
                <div className="assistant-refined">
                  <span className="muted">Local model phrasing</span>
                  <p>{message.refined}</p>
                </div>
              )}
              {message.refineError && <p className="assistant-error">{message.refineError}</p>}
              {message.toolName && (
                <div className="assistant-tool" data-purlin-id={`proposal-${message.id}`}>
                  <span className="muted">Tool · {message.toolName}</span>
                  {description && (
                    <div className="assistant-proposal-diff" data-purlin-id={`proposal-diff-${message.id}`}>
                      <span className="pill">Risk · {description.risk}</span>
                      {description.lines.length > 0 && (
                        <ul>{description.lines.map((line) => <li key={line}>{line}</li>)}</ul>
                      )}
                    </div>
                  )}
                  {message.planned && !message.applied && (() => {
                    const tool = message.toolName ?? '';
                    const needsConfirm = requiresSecondConfirm(tool);
                    const armed = confirmTool === message.id;
                    return (
                      <button
                        className="assistant-link"
                        data-purlin-id={`approve-${message.id}`}
                        onClick={() => {
                          if (needsConfirm && !armed) { setConfirmTool(message.id); return; }
                          setConfirmTool(null);
                          if (message.planned) onManageAction(message.planned);
                          setMessages((current) => current.map((entry) => entry.id === message.id ? { ...entry, applied: true } : entry));
                        }}
                      >{armed ? `Confirm ${tool}` : 'Approve change'}</button>
                    );
                  })()}
                  {message.planned && !message.applied && requiresSecondConfirm(message.toolName ?? '') && (
                    <span className="muted">This changes shared state. Approve twice to apply.</span>
                  )}
                  {message.applied && <span className="pill applied-pill">Applied</span>}
                  {!message.planned && <span className="assistant-error">Rejected — not a safe operation.</span>}
                </div>
              )}
              {message.answer?.view && (
                <button className="assistant-link" onClick={() => onNavigate(message.answer!.view!)}>
                  {VIEW_LABELS[message.answer.view]} <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          );
        })}

        {surfaces.length > 0 && (
          <section className="a2ui-surfaces" aria-label="A2UI cards">
            {surfaces.map((surface) => (
              <div className="a2ui-surface" key={surface.id} data-purlin-id={`a2ui-${surface.id}`}>
                <A2uiSurface surface={surface} />
              </div>
            ))}
          </section>
        )}
      </div>

      <form className="assistant-form" onSubmit={(event) => { event.preventDefault(); void ask(input); }}>
        <label className="assistant-refine-toggle" data-purlin-id="assistant-mode">
          <input type="checkbox" checked={manage} onChange={(event) => setManage(event.target.checked)} />
          Manage with LLM
        </label>
        <label className="assistant-field">
          <span>{manage ? 'Ask the agent' : 'Ask the guide'}</span>
          <input
            ref={inputRef}
            data-purlin-id="assistant-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="How do I…?"
            autoComplete="off"
          />
        </label>
        <label className="assistant-refine-toggle">
          <input type="checkbox" checked={refine} onChange={(event) => setRefine(event.target.checked)} />
          Refine with local model
        </label>
        <button data-purlin-id="assistant-send" className="assistant-send" type="submit" disabled={busy || !input.trim()}>
          {busy ? 'Refining…' : 'Ask'}
        </button>
      </form>
      <p className="assistant-note">
        {manage
          ? 'Tool choice is proposal-only: you approve every change. Cloud use requires explicit opt-in in Settings.'
          : 'Refining uses a configured local provider only. No cloud call is made from the guide.'}
      </p>
    </div>
  );
}
