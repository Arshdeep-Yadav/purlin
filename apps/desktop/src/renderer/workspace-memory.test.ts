import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const panel = fs.readFileSync(path.resolve(here, 'WorkspaceMemory.tsx'), 'utf8');
const app = fs.readFileSync(path.resolve(here, 'App.tsx'), 'utf8');
const shared = fs.readFileSync(path.resolve(here, '../shared.ts'), 'utf8');
const bridge = fs.readFileSync(path.resolve(here, '../preload/bridge.ts'), 'utf8');
const main = fs.readFileSync(path.resolve(here, '../main/index.ts'), 'utf8');

describe('workspace memory panel', () => {
  it('shows active memories with source, attribution and expiry', () => {
    expect(panel).toContain('Workspace memory');
    expect(panel).toContain('sourceRef');
    expect(panel).toContain('actorId');
    expect(panel).toContain('expiresAt');
    expect(panel).toContain('data-purlin-id="memory-panel"');
  });

  it('proposes forget for a human to confirm and saves guidance as a human-only write', () => {
    expect(panel).toContain('type: \'memory.decide\'');
    expect(panel).toContain('decision: \'forget\'');
    expect(panel).toContain('Confirm forget');
    expect(panel).toContain('type: \'guidance.save\'');
    expect(panel).toContain('<textarea');
    expect(panel).toContain('data-purlin-id="memory-guidance-save"');
    expect(panel).not.toContain('chat');
  });

  it('carries the no-auto-write note', () => {
    expect(panel).toContain('Memory never writes by itself. Sources and expiry are shown.');
  });

  it('is reachable from the app and feeds manage context without becoming instructions', () => {
    expect(app).toContain('<WorkspaceMemory');
    expect(app).toContain('activeMemories:');
    expect(app).toContain('guidance:');
    expect(app).toContain('data-purlin-id="nav-memory"');
    expect(app).toContain('contextText={manageContext}');
  });

  it('bridges memory and guidance reads; guidance writes go through cmd:dispatch only', () => {
    expect(shared).toContain('memories(');
    expect(shared).toContain('guidance(');
    expect(shared).not.toContain('saveGuidance(');
    expect(bridge).toContain("'memory:list'");
    expect(bridge).toContain("'guidance:get'");
    expect(bridge).not.toContain("'guidance:save'");
    expect(main).not.toContain("handle('guidance:save'");
    expect(main).toContain("handle('cmd:dispatch'");
  });
});
