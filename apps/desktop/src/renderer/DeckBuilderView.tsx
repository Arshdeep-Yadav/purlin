import { useEffect, useMemo, useState } from 'react';
import type { Decision, Whiteboard } from '@purlin/core';
import type { Presentation, Slide } from '../shared';
import { pptxSlides } from './presentation';

function framesOf(board: Whiteboard | null): string[] {
  if (!board) return [];
  try {
    const scene = JSON.parse(board.sceneJson) as { elements?: Array<{ type?: string; name?: string | null }> };
    return (scene.elements ?? []).filter((element) => element.type === 'frame').map((element) => element.name ?? 'Untitled frame');
  } catch {
    return [];
  }
}

export function DeckBuilderView({ boardId }: { boardId: string }) {
  const [board, setBoard] = useState<Whiteboard | null>(null);
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [title, setTitle] = useState('Presentation');
  const [slides, setSlides] = useState<Slide[]>([]);
  const [context, setContext] = useState<{ issues: string[]; decisions: string[] }>({ issues: [], decisions: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([
      window.purlin.getBoard(boardId),
      window.purlin.deckGet(boardId),
      window.purlin.bootstrapNow(),
    ]).then(([loadedBoard, deck, boot]) => {
      setBoard(loadedBoard);
      if (deck) { setPresentation(deck); setTitle(deck.title); setSlides(deck.slides); }
      if (boot) {
        setContext({
          issues: boot.issues.slice(0, 40).map((issue) => `${issue.identifier}: ${issue.title}`),
          decisions: (boot.decisions ?? []).slice(0, 20).map((decision: Decision) => decision.title),
        });
      }
    }).catch(() => setMessage('Could not load this board.'));
  }, [boardId]);

  const frameNames = useMemo(() => framesOf(board), [board]);

  const generate = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const sources = [
        { type: 'help' as const, id: 'frames', text: JSON.stringify(frameNames), sensitivity: 'S2' as const },
        { type: 'help' as const, id: 'issues', text: JSON.stringify(context.issues), sensitivity: 'S2' as const },
        { type: 'help' as const, id: 'decisions', text: JSON.stringify(context.decisions), sensitivity: 'S2' as const },
      ];
      const result = await window.purlin.aiPropose('generateSlides', sources);
      if ('ok' in result) { setMessage(result.message); return; }
      const proposal = result.proposal as { kind?: string; slides?: Slide[] } | null;
      if (proposal?.kind === 'slides' && Array.isArray(proposal.slides) && proposal.slides.length) {
        setSlides(proposal.slides);
        setMessage('Draft generated — review every slide, then Save presentation.');
      } else {
        setMessage(result.text || 'No slides were generated. Add them manually.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The model is unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    void window.purlin.deckSave(boardId, title, slides).then((saved) => {
      setPresentation(saved);
      setMessage('Presentation saved.');
    });
  };

  const present = () => {
    if (!slides.length) { setMessage('Add at least one slide first.'); return; }
    void window.purlin.presentationStart({
      boardId,
      sceneJson: board?.sceneJson ?? '{"elements":[]}',
      slides: slides.map((slide) => JSON.stringify(slide)),
    });
  };

  const updateSlide = (index: number, patch: Partial<Slide>) => {
    setSlides((current) => current.map((slide, at) => at === index ? { ...slide, ...patch } : slide));
  };

  return (
    <div className="deck-builder" data-purlin-id="deck-builder">
      <div className="page-head">
        <div>
          <h1>Create presentation</h1>
          <p>Build slides from this board’s frames, issues and decisions. AI drafts are proposals — nothing is saved until you say so.</p>
        </div>
        <div className="assistant-status">
          {presentation && <span className="pill">Saved {new Date(presentation.updatedAt).toLocaleTimeString()}</span>}
          <button className="ghost" onClick={() => void generate()} disabled={busy} data-purlin-id="deck-generate">
            {busy ? 'Generating…' : 'Generate with AI'}
          </button>
          <button onClick={save} disabled={!title.trim() || slides.length === 0} data-purlin-id="deck-save">Save presentation</button>
          <button className="ghost" onClick={present} disabled={slides.length === 0} data-purlin-id="deck-present">Present</button>
          <button className="ghost" data-purlin-id="deck-export-pptx" disabled={slides.length === 0} onClick={() => void window.purlin.exportPptx(title, pptxSlides({ title, slides }))}>Export PPTX</button>
        </div>
      </div>

      {message && <p className="deck-message" role="status">{message}</p>}

      <div className="deck-meta">
        <label>Presentation title
          <input data-purlin-id="deck-title" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <span className="muted">{frameNames.length} board frames · {context.issues.length} issues · {context.decisions.length} decisions</span>
      </div>

      <div className="deck-slides">
        {slides.map((slide, index) => (
          <article className="deck-slide" key={index} data-purlin-id={`slide-${index + 1}`}>
            <header><span className="count">{index + 1}</span>
              <button className="ghost" aria-label="Remove slide" onClick={() => setSlides((current) => current.filter((_, at) => at !== index))}>×</button>
            </header>
            <label>Title
              <input value={slide.title} onChange={(event) => updateSlide(index, { title: event.target.value })} />
            </label>
            <label>Bullets (one per line)
              <textarea value={slide.bullets.join('\n')} onChange={(event) => updateSlide(index, { bullets: event.target.value.split('\n').filter(Boolean) })} />
            </label>
            <label>Speaker note
              <textarea value={slide.note ?? ''} onChange={(event) => updateSlide(index, { note: event.target.value })} placeholder="Optional presenter note…" />
            </label>
          </article>
        ))}
        <button className="deck-add" onClick={() => setSlides((current) => [...current, { title: `Slide ${current.length + 1}`, bullets: [] }])}>+ Add slide</button>
      </div>
    </div>
  );
}
