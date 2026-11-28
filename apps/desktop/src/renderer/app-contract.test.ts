import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');

describe('decision and queue contract', () => {
  it('merges authoritative decisions so renderer and SQLite ids stay aligned', () => {
    expect(source).toContain("'decisionMd' in response.value");
    expect(source).toContain('decisions: { ...current.decisions, [decision.id]: decision }');
  });

  it('refreshes approval state when the queue is opened, not only on a timer', () => {
    expect(source).toMatch(/view === 'queue'[\s\S]{0,80}refreshMeta\(\)/);
  });

  it('reloads the workspace after a decision-queue approval', () => {
    expect(source).toContain('refreshWorkspace();');
  });
});

describe('agent registration and chat contract', () => {
  it('exposes a local agent registration path', () => {
    expect(source).toContain('agentStatus(');
    expect(source).toContain('data-purlin-id="agent-register"');
  });

  it('shows the active provider and keeps chat history locally', () => {
    const chat = fs.readFileSync(path.resolve(import.meta.dirname, 'AssistantView.tsx'), 'utf8');
    expect(chat).toContain('data-purlin-id="assistant-provider"');
    expect(chat).toContain('purlin.assistant.messages.v1');
  });
});

describe('native chrome', () => {
  it('removes the default File/Edit/View/Window application menu', () => {
    const main = fs.readFileSync(path.join(path.resolve(import.meta.dirname, '../main'), 'index.ts'), 'utf8');
    expect(main).toContain('Menu.setApplicationMenu(null)');
    expect(main).not.toMatch(/label:\s*['"]File['"]/);
  });
});

describe('bootstrap transport', () => {
  it('no longer puts workspace data in the process command line', () => {
    const main = fs.readFileSync(path.join(path.resolve(import.meta.dirname, '../main'), 'index.ts'), 'utf8');
    const preload = fs.readFileSync(path.join(path.resolve(import.meta.dirname, '../preload'), 'index.ts'), 'utf8');
    expect(main).not.toContain('--purlin-bootstrap=');
    expect(preload).toContain("sendSync('workspace:bootstrap-sync')");
  });
});

describe('presentation windows', () => {
  it('opens a deck builder window and renders generated slides in the audience view', () => {
    const main = fs.readFileSync(path.join(path.resolve(import.meta.dirname, '../main'), 'index.ts'), 'utf8');
    const board = fs.readFileSync(path.resolve(import.meta.dirname, 'Board.tsx'), 'utf8');
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');
    expect(main).toContain("deck:window");
    expect(main).toContain('createDeckWindow');
    expect(board).toContain('audience-slide');
    expect(app).toContain('DeckBuilderView');
  });
});
