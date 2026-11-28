import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');
const app = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const main = fs.readFileSync(path.join(root, 'apps/desktop/src/main/index.ts'), 'utf8');

function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe('silent-failure audit fixes', () => {
  it('rolls back optimistic state and reports a thrown dispatch error', () => {
    const run = between(app, 'const run = useCallback', 'const onKey = (event: KeyboardEvent)');
    expect(run).toMatch(/try\s*\{[\s\S]*await window\.purlin\.dispatch\(command\)[\s\S]*\}\s*catch\s*\(/);
    expect(run.match(/failedDispatch\(before,/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(run.match(/stateRef\.current = outcome\.state/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(run).toMatch(/catch\s*\(\s*error[\s\S]*failedDispatch\(before, error\)/);
    expect(run.match(/notify\(outcome\.message\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/dispatchOutcome.ts'), 'utf8')).toContain('export function failedDispatch');
  });

  it('uses allSettled in refreshMeta and surfaces at most one concise error', () => {
    const refresh = between(app, 'const refreshMeta = useCallback', "void window.purlin?.authStatus?.()");
    expect(refresh).toContain('Promise.allSettled');
    expect(refresh).not.toMatch(/\]\)\.then\(\(\[/);
    expect(refresh).toMatch(/rejected[\s\S]{0,300}notify\(/);
  });

  it('returns a typed failure from relation:link and notifies on both renderer paths', () => {
    expect(main).toContain("handle('relation:link'");
    expect(main).toMatch(/catch\s*\(\s*error[\s\S]{0,200}ok:\s*false[\s\S]{0,80}error:/);
    expect(app.match(/if \(result && 'ok' in result && !result\.ok\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(app).toContain('notify(result.error)');
    expect(app).toContain('onError(result.error)');
  });

  it('reopens the database and scheduler on macOS activate', () => {
    expect(main).toMatch(/app\.on\('activate'[\s\S]{0,500}if\s*\(\s*!db\s*\)[\s\S]{0,300}openWorkspace\(\)/);
    expect(main).toMatch(/app\.on\('activate'[\s\S]{0,500}startScheduler\(db\)/);
  });
});
