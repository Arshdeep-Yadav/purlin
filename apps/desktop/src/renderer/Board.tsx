import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '@excalidraw/excalidraw/index.css';
import { ulid, type Command, type Whiteboard } from '@purlin/core';
import type { FrameComment, PresentationState, Slide } from '../shared';
import { animationSteps, revealedElements } from './presentation';
import { attributionSummary } from './board-attribution';
import { BOARD_TOOLS, sanitizeAppState, starterSlides } from './board-tools';
import { STARTER_DIAGRAM_SOURCE, diagramLegend, isFlowchartSource, readDiagramSource, setDiagramSource } from './diagram-source.js';

const Excalidraw = lazy(() => import('@excalidraw/excalidraw').then((module) => ({ default: module.Excalidraw })));

async function serialize(elements: unknown, appState: unknown, files: unknown): Promise<string> {
  const { serializeAsJSON } = await import('@excalidraw/excalidraw');
  return serializeAsJSON(elements as never, appState as never, files as never, 'local');
}

export type SimpleElement = {
  id: string;
  type: string;
  name?: string | null;
  text?: string | null;
  frameId?: string | null;
  customData?: { slidesOrder?: number; presenterNotes?: string; [key: string]: unknown };
};

type Scene = {
  elements: SimpleElement[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
};

type BoardApi = {
  scrollToContent(targets: SimpleElement[], opts: { fitToContent: boolean; animate: boolean }): void;
  getSceneElements(): SimpleElement[];
  getAppState(): { selectedElementIds?: Record<string, boolean> };
  setActiveTool(tool: { type: string }): void;
  updateScene(change: { elements?: SimpleElement[]; appState?: Record<string, unknown> }): void;
};

function parseScene(sceneJson: string): Scene {
  try {
    const value = JSON.parse(sceneJson) as Scene;
    return { elements: value.elements ?? [], appState: value.appState ?? {}, files: value.files ?? {} };
  } catch {
    return { elements: [], appState: {}, files: {} };
  }
}

export function framesOf(elements: SimpleElement[]): SimpleElement[] {
  return elements
    .map((element, index) => ({ element, index }))
    .filter(({ element }) => element.type === 'frame')
    .sort((a, b) => {
      const orderA = a.element.customData?.slidesOrder;
      const orderB = b.element.customData?.slidesOrder;
      if (typeof orderA === 'number' && typeof orderB === 'number') return orderA - orderB;
      if (typeof orderA === 'number') return -1;
      if (typeof orderB === 'number') return 1;
      return a.index - b.index;
    })
    .map(({ element }) => element);
}

function slideElements(elements: SimpleElement[], frame: SimpleElement): SimpleElement[] {
  return elements.filter((element) => element.id === frame.id || element.frameId === frame.id);
}

export function BoardEditor({ board, run, onBack, onOpenBoard }: {
  board: Whiteboard;
  run: (command: Command) => Promise<boolean>;
  onBack: () => void;
  onOpenBoard: (boardId: string) => void;
}) {
  const apiRef = useRef<BoardApi | null>(null);
  const scene = useMemo(() => parseScene(board.sceneJson), [board.id, board.sceneJson]);
  const sceneRef = useRef(scene);
  const [diagramRevision, setDiagramRevision] = useState(0);
  const [selectedFrameId, setSelectedFrameId] = useState('');
  const frames = useMemo(() => framesOf(sceneRef.current.elements), [scene, diagramRevision]);
  const attribution = useMemo(() => attributionSummary(scene.elements), [scene]);
  const [presenting, setPresenting] = useState(false);
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [diagramDraft, setDiagramDraft] = useState('');
  const [activeTool, setActiveTool] = useState('selection');
  const [notesOpen, setNotesOpen] = useState(false);
  const [frameComments, setFrameComments] = useState<FrameComment[]>([]);
  const [commentFrame, setCommentFrame] = useState('');
  const [commentText, setCommentText] = useState('');
  const timerRef = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);

  const save = useCallback((elements: readonly SimpleElement[], appState: unknown, files: unknown) => {
    // A diagram source is applied locally; keep it attached when Excalidraw
    // hands us its own copy of the scene during ordinary editing.
    const merged = elements.map((element) => {
      const stored = readDiagramSource(sceneRef.current.elements.find((item) => item.id === element.id));
      return stored && !readDiagramSource(element)
        ? setDiagramSource([element], element.id, stored.source, stored.updatedAt)[0]!
        : element;
    });
    const selectedId = Object.entries(
      (appState as { selectedElementIds?: Record<string, boolean> } | null)?.selectedElementIds ?? {},
    ).find(([, selected]) => selected)?.[0];
    const selectedElement = selectedId ? merged.find((element) => element.id === selectedId) : undefined;
    const nextFrameId = selectedElement?.type === 'frame' ? selectedElement.id : selectedElement?.frameId ?? '';
    setSelectedFrameId((value) => value === nextFrameId ? value : nextFrameId);
    sceneRef.current = {
      elements: merged,
      appState: sanitizeAppState((appState ?? {}) as Record<string, unknown>),
      files: (files ?? {}) as Record<string, unknown>,
    };
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const current = sceneRef.current;
      void serialize(current.elements, current.appState, current.files).then((sceneJson) => run({
        type: 'board.save',
        commandId: ulid(),
        actor: { type: 'user', id: 'local' },
        input: { id: board.id, title: board.title, sceneJson },
      }));
    }, 400);
  }, [board.id, board.title, run]);

  const goTo = useCallback((next: number) => {
    const api = apiRef.current;
    const frame = frames[next];
    if (!api || !frame) return;
    setIndex(next);
    setStep(0);
    const visible = revealedElements(sceneRef.current.elements, frame.id, 0);
    api.scrollToContent(slideElements(visible as SimpleElement[], frame), { fitToContent: true, animate: false });
    void window.purlin.presentationSlide(next, 0);
  }, [frames]);

  const saveNote = useCallback((note: string) => {
    const frame = frames[index];
    if (!frame) return;
    const elements = sceneRef.current.elements.map((element) => element.id === frame.id
      ? { ...element, customData: { ...(element.customData ?? {}), presenterNotes: note } }
      : element);
    sceneRef.current = { ...sceneRef.current, elements };
    void serialize(elements, sceneRef.current.appState, sceneRef.current.files).then((sceneJson) => run({
      type: 'board.save', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: board.id, title: board.title, sceneJson },
    }));
  }, [board.id, board.title, frames, index, run]);

  useEffect(() => {
    setNoteDraft(frames[index]?.customData?.presenterNotes ?? '');
  }, [frames, index]);

  const advance = useCallback(() => {
    const frame = frames[index];
    if (!frame) return;
    const steps = animationSteps(sceneRef.current.elements, frame.id);
    if (step < steps.length) {
      const nextStep = step + 1;
      setStep(nextStep);
      void window.purlin.presentationSlide(index, nextStep);
      return;
    }
    goTo(Math.min(index + 1, frames.length - 1));
  }, [frames, goTo, index, step]);

  const back = useCallback(() => {
    if (step > 0) {
      const nextStep = step - 1;
      setStep(nextStep);
      void window.purlin.presentationSlide(index, nextStep);
      return;
    }
    goTo(Math.max(index - 1, 0));
  }, [goTo, index, step]);

  const animateSelection = useCallback(() => {
    const api = apiRef.current;
    const frame = frames[index];
    if (!api || !frame) return;
    const selected = api.getAppState().selectedElementIds ?? {};
    const ids = new Set(Object.keys(selected).filter((id) => selected[id]));
    if (!ids.size) return;
    const nextStep = animationSteps(sceneRef.current.elements, frame.id).length + 1;
    const elements = sceneRef.current.elements.map((element) => ids.has(element.id) ? {
      ...element,
      frameId: frame.id,
      customData: { ...(element.customData ?? {}), presentationAnimation: { type: 'fade' as const, frameId: frame.id, step: nextStep, withPrevious: false } },
    } : element);
    sceneRef.current = { ...sceneRef.current, elements };
    void serialize(elements, sceneRef.current.appState, sceneRef.current.files).then((sceneJson) => run({
      type: 'board.save', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: board.id, title: board.title, sceneJson },
    }));
  }, [board.id, board.title, frames, index, run]);

  const selectTool = useCallback((type: string) => {
    apiRef.current?.setActiveTool({ type });
    setActiveTool(type);
  }, []);

  const addSlidesToBoard = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    const originX = elements.reduce((max, element) => {
      const width = Number((element as { width?: number }).width ?? 0);
      const x = Number((element as { x?: number }).x ?? 0);
      return Math.max(max, x + width + 160);
    }, 0);
    const { convertToExcalidrawElements } = await import('@excalidraw/excalidraw');
    const frames = convertToExcalidrawElements(starterSlides(3, originX) as never);
    const nextElements = [...elements, ...frames] as never;
    api.updateScene({ elements: nextElements });
    sceneRef.current = { ...sceneRef.current, elements: nextElements as SimpleElement[] };
    void serialize(nextElements as SimpleElement[], sceneRef.current.appState, sceneRef.current.files).then((sceneJson) => run({
      type: 'board.save', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: board.id, title: board.title, sceneJson },
    }));
    api.setActiveTool({ type: 'frame' });
    setActiveTool('frame');
  }, [board.id, board.title, run]);

  const newPresentationBoard = useCallback(async () => {
    const { convertToExcalidrawElements } = await import('@excalidraw/excalidraw');
    const id = ulid();
    const sceneJson = JSON.stringify({
      type: 'excalidraw', version: 2, source: 'purlin-presentation',
      elements: convertToExcalidrawElements(starterSlides(3, 0) as never), appState: {}, files: {},
    });
    void run({
      type: 'board.save', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id, title: 'Presentation', sceneJson },
    }).then(() => onOpenBoard(id));
  }, [onOpenBoard, run]);

  const exportDeck = useCallback(async () => {
    const api = apiRef.current;
    if (!api || frames.length === 0) return;
    const { exportToCanvas } = await import('@excalidraw/excalidraw');
    const slides: Array<{ title: string; dataUrl: string }> = [];
    for (const frame of frames) {
      const elements = api.getSceneElements().filter((element) => element.id === frame.id || element.frameId === frame.id);
      const canvas = await exportToCanvas({
        elements: elements as never,
        appState: sceneRef.current.appState as never,
        files: sceneRef.current.files as never,
        exportingFrame: frame as never,
        maxWidthOrHeight: 1600,
      });
      slides.push({ title: frame.name ?? '', dataUrl: canvas.toDataURL('image/png') });
    }
    await window.purlin.exportPdf(board.title, slides);
  }, [board.title, frames]);

  const exportPptx = useCallback(async () => {
    const api = apiRef.current;
    if (!api || frames.length === 0) return;
    const { exportToCanvas } = await import('@excalidraw/excalidraw');
    const slides: Array<{ title: string; dataUrl: string }> = [];
    for (const frame of frames) {
      const canvas = await exportToCanvas({
        elements: api.getSceneElements().filter((element) => element.id === frame.id || element.frameId === frame.id) as never,
        appState: sceneRef.current.appState as never,
        files: sceneRef.current.files as never,
        exportingFrame: frame as never,
        maxWidthOrHeight: 1600,
      });
      slides.push({ title: frame.name ?? '', dataUrl: canvas.toDataURL('image/png') });
    }
    await window.purlin.exportPptx(board.title, slides);
  }, [board.title, frames]);

  const start = useCallback(() => {
    if (frames.length === 0) return;
    const api = apiRef.current;
    api?.updateScene({ appState: { viewModeEnabled: true } });
    void serialize(sceneRef.current.elements, sceneRef.current.appState, sceneRef.current.files).then((sceneJson) => {
      void window.purlin.presentationStart({
        boardId: board.id,
        sceneJson,
        slides: frames.map((frame) => frame.id),
      });
    });
    setPresenting(true);
    setIndex(0);
    setElapsed(0);
    setTimerRunning(true);
    timerRef.current = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    window.setTimeout(() => goTo(0), 50);
  }, [board.id, frames, goTo]);

  const stop = useCallback(() => {
    apiRef.current?.updateScene({ appState: { viewModeEnabled: false } });
    void window.purlin.presentationStop();
    if (timerRef.current) window.clearInterval(timerRef.current);
    setPresenting(false);
    setTimerRunning(false);
    setNotesOpen(false);
  }, []);

  useEffect(() => {
    void window.purlin.frameComments(board.id).then(setFrameComments).catch(() => undefined);
  }, [board.id]);

  useEffect(() => {
    if (!presenting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); stop(); return; }
      if (event.key === 'ArrowRight' || event.key === ' ') { event.preventDefault(); advance(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); back(); }
      if (event.key.toLowerCase() === 'n') setNotesOpen((open) => !open);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [presenting, advance, back, stop]);

  useEffect(() => () => {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      const current = sceneRef.current;
      void serialize(current.elements, current.appState, current.files).then((sceneJson) => run({
        type: 'board.save', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { id: board.id, title: board.title, sceneJson },
      }));
    }
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, [board.id, board.title, run]);

  const toggleTimer = () => {
    if (timerRunning) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      setTimerRunning(false);
    } else {
      timerRef.current = window.setInterval(() => setElapsed((value) => value + 1), 1000);
      setTimerRunning(true);
    }
  };
  const resetTimer = () => { setElapsed(0); if (timerRef.current) window.clearInterval(timerRef.current); setTimerRunning(false); };

  const currentFrame = frames.find((frame) => frame.id === selectedFrameId) ?? frames[index];
  const storedDiagram = currentFrame ? readDiagramSource(currentFrame) : null;
  useEffect(() => {
    setDiagramDraft(storedDiagram?.source ?? '');
  }, [storedDiagram?.source, currentFrame?.id]);
  const diagramLines = useMemo(
    () => diagramLegend(storedDiagram?.source ?? '', diagramDraft),
    [storedDiagram?.source, diagramDraft],
  );
  const canApplyDiagram = Boolean(currentFrame && storedDiagram && isFlowchartSource(diagramDraft) && diagramDraft !== storedDiagram.source);
  const applyDiagramSource = useCallback(() => {
    if (!currentFrame || !storedDiagram || !isFlowchartSource(diagramDraft)) return;
    // Local customData only: no serialize, no board.save, no IPC, no network.
    const elements = setDiagramSource(sceneRef.current.elements, currentFrame.id, diagramDraft);
    sceneRef.current = { ...sceneRef.current, elements };
    setDiagramRevision((value) => value + 1);
  }, [currentFrame, storedDiagram, diagramDraft]);
  const addDiagramSource = useCallback(() => {
    const frame = frames.find((item) => item.id === selectedFrameId) ?? frames[index];
    if (!frame || readDiagramSource(frame)) return;
    const elements = setDiagramSource(sceneRef.current.elements, frame.id, STARTER_DIAGRAM_SOURCE);
    sceneRef.current = { ...sceneRef.current, elements };
    setDiagramRevision((value) => value + 1);
    setDiagramDraft(STARTER_DIAGRAM_SOURCE);
  }, [frames, index, selectedFrameId]);

  const nextFrame = frames[index + 1];
  const nextTitle = nextFrame?.name ?? (nextFrame ? sceneRef.current.elements.find((element) => element.frameId === nextFrame.id && element.type === 'text')?.text : undefined) ?? 'End of deck';
  const mmss = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <div className="board-host">
      <div className="board-bar">
        <button className="ghost" onClick={onBack}>← Issues</button>
        <strong>{board.title}</strong>
        <span className="muted">{frames.length} frames</span>
        <span className="board-attribution" data-purlin-id="board-attribution" aria-label="Board attribution" title="Who created these board objects">
          {attribution.length > 0
            ? attribution.map((line) => <span key={line}>{line}</span>)
            : <span className="muted">No attributed objects</span>}
        </span>
        <button data-purlin-id="board-create-presentation" onClick={() => void addSlidesToBoard()}>Create presentation</button>
        <button data-purlin-id="board-new-presentation" className="ghost" onClick={() => void newPresentationBoard()}>New deck board</button>
        <button data-purlin-id="board-text-deck" className="ghost" onClick={() => void window.purlin.deckWindow(board.id)}>Text / AI deck</button>
        <button data-purlin-id="board-frame-tool" className="ghost" onClick={() => selectTool('frame')}>＋ Frame</button>
        <button data-purlin-id="board-diagram-source" className="ghost" onClick={addDiagramSource} disabled={!currentFrame || Boolean(storedDiagram)}>Diagram source</button>
        <button onClick={start} disabled={frames.length === 0} title={frames.length ? 'Present board frames' : 'Add a frame, or create a presentation'}>Present</button>
        <button className="ghost" onClick={() => void exportDeck()} disabled={frames.length === 0}>Export PDF</button>
        <button className="ghost" data-purlin-id="board-export-pptx" onClick={() => void exportPptx()} disabled={frames.length === 0}>Export PPTX</button>
      </div>
      {currentFrame && storedDiagram && (
        <div data-purlin-id="diagram-source-panel" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: '1px solid #4a4a52' }}>
          <strong>Diagram source · {currentFrame.name ?? currentFrame.id}</strong>
          <textarea
            data-purlin-id="diagram-source-textarea"
            aria-label="Diagram source"
            spellCheck={false}
            rows={4}
            value={diagramDraft}
            onChange={(event) => setDiagramDraft(event.target.value)}
            style={{ flex: '1 1 320px', minWidth: 240, fontFamily: 'monospace', fontSize: 12 }}
          />
          <div data-purlin-id="diagram-source-legend" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontFamily: 'monospace', fontSize: 12 }}>
            {diagramLines.length > 0 ? diagramLines.map((line, at) => <span key={`${at}-${line}`}>{line}</span>) : <span className="muted">No changes</span>}
          </div>
          <button data-purlin-id="diagram-source-apply" className="ghost" disabled={!canApplyDiagram} onClick={applyDiagramSource}>Apply source</button>
        </div>
      )}
      <div className="frame-comments">
        <select aria-label="Frame to comment on" value={commentFrame} onChange={(event) => setCommentFrame(event.target.value)}>
          <option value="">Select frame…</option>
          {frames.map((frame) => <option key={frame.id} value={frame.id}>{frame.name ?? frame.id}</option>)}
        </select>
        <input aria-label="Frame comment" value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Async feedback on this frame…" />
        <button disabled={!commentFrame || !commentText.trim()} onClick={() => {
          void run({
            type: 'comment.frame', commandId: ulid(), actor: { type: 'user', id: 'local' },
            input: { boardId: board.id, frameId: commentFrame, body: commentText },
          }).then(() => window.purlin.frameComments(board.id)).then(setFrameComments);
          setCommentText('');
        }}>Comment on frame</button>
        {frameComments.filter((comment) => !comment.resolvedAt).slice(0, 5).map((comment) => (
          <span className="frame-comment" key={comment.id}>
            <strong>{frames.find((frame) => frame.id === comment.frameId)?.name ?? comment.frameId}</strong>: {comment.body}
            <button className="ghost" onClick={() => void window.purlin.resolveFrameComment(comment.id).then(() => window.purlin.frameComments(board.id)).then(setFrameComments)}>Resolve</button>
          </span>
        ))}
      </div>
      <div className="board-workspace">
      <div className="board-toolbox" role="toolbar" aria-label="Whiteboard tools">
        {BOARD_TOOLS.map((tool) => (
          <button
            key={tool.type}
            className={activeTool === tool.type ? 'active' : ''}
            data-purlin-id={`board-tool-${tool.type}`}
            aria-label={tool.label}
            title={tool.label}
            onClick={() => selectTool(tool.type)}
          >{tool.glyph}</button>
        ))}
      </div>
      <div className="board-canvas">
        <Suspense fallback={<div className="board-warm">Preparing canvas…</div>}>
          <Excalidraw
            excalidrawAPI={(api) => { apiRef.current = api as unknown as BoardApi; }}
            initialData={{ elements: scene.elements as never, appState: sanitizeAppState(scene.appState ?? {}) as never, scrollToContent: true }}
            onChange={(elements, appState, files) => save(elements as unknown as readonly SimpleElement[], appState, files)}
          />
        </Suspense>
      </div>
      </div>

      {presenting && (
        <div className="presenter">
          <div className="presenter-top">
            <span>
              {index + 1} / {frames.length} · {frames[index]?.name ?? 'Untitled frame'}
              <span className="muted"> · step {step + 1} / {animationSteps(sceneRef.current.elements, frames[index]?.id ?? '').length + 1}</span>
            </span>
            <span className="muted">Next · {nextTitle}</span>
            <span className="mono">
              {mmss}
              <button className="ghost" onClick={toggleTimer}>{timerRunning ? 'Pause' : 'Start'}</button>
              <button className="ghost" onClick={resetTimer}>Reset</button>
            </span>
          </div>
          <div className="presenter-actions">
            <button className="ghost" onClick={() => goTo(Math.max(index - 1, 0))}>← Prev</button>
            <button className="ghost" onClick={() => goTo(Math.min(index + 1, frames.length - 1))}>Next →</button>
            <button className="ghost" data-purlin-id="presenter-animate" onClick={animateSelection}>Animate selection</button>
            <button className="ghost" onClick={() => setNotesOpen((open) => !open)}>Notes (N)</button>
            <button className="ghost" onClick={stop}>Exit (Esc)</button>
          </div>
          {notesOpen && (
            <div className="notes">
              <label>Speaker notes for “{frames[index]?.name ?? 'Untitled frame'}”
                <textarea
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value)}
                  onBlur={() => saveNote(noteDraft)}
                  placeholder="What to say on this slide…"
                />
              </label>
              <button className="ghost" onClick={() => saveNote(noteDraft)}>Save note</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AudienceView() {
  const [state, setState] = useState<PresentationState | null>(null);
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState(0);
  const apiRef = useRef<BoardApi | null>(null);
  const scene = useMemo(() => parseScene(state?.sceneJson ?? '{"elements":[]}'), [state?.sceneJson]);
  const generatedSlides = useMemo(() => (state?.slides ?? []).map((value) => {
    try {
      const parsed = JSON.parse(value) as Slide;
      return typeof parsed?.title === 'string' ? parsed : null;
    } catch { return null; }
  }).filter((slide): slide is Slide => slide !== null), [state?.slides]);

  useEffect(() => {
    void window.purlin.presentationState().then((value) => setState(value));
    window.purlin.onPresentationSlide((next, nextStep = 0) => { setIndex(next); setStep(nextStep); });
  }, []);

  useEffect(() => {
    if (!state || generatedSlides.length > 0) return;
    const elements = parseScene(state.sceneJson).elements;
    const frame = framesOf(elements)[index];
    if (frame && apiRef.current) {
      const visibleIds = new Set(revealedElements(elements, frame.id, step).map((item) => item.id));
      const hidden = elements.filter((item) => item.frameId === frame.id && !visibleIds.has(item.id)).map((item) => item.id);
      apiRef.current.updateScene({
        elements: elements.map((item) => hidden.includes(item.id) ? { ...item, isDeleted: true } : item),
      });
      apiRef.current.scrollToContent(slideElements(visibleIds.size ? elements.filter((item) => visibleIds.has(item.id)) : elements, frame), { fitToContent: true, animate: false });
    }
  }, [index, step, state, generatedSlides.length]);

  if (generatedSlides.length > 0) {
    const slide = generatedSlides[Math.min(index, generatedSlides.length - 1)]!;
    return (
      <div className="audience audience-slide" data-purlin-id="audience-slide">
        <div className="slide-counter">{index + 1} / {generatedSlides.length}</div>
        <div className="slide-content">
          <h1>{slide.title}</h1>
          <ul>{slide.bullets.map((bullet, at) => <li key={at}>{bullet}</li>)}</ul>
        </div>
        {slide.note && <div className="slide-note">{slide.note}</div>}
      </div>
    );
  }

  return (
    <div className="audience">
      <Suspense fallback={null}>
        <Excalidraw
          excalidrawAPI={(api) => { apiRef.current = api as unknown as BoardApi; }}
          initialData={{ elements: scene.elements as never, appState: { viewModeEnabled: true } as never }}
          viewModeEnabled
          zenModeEnabled
        />
      </Suspense>
    </div>
  );
}
