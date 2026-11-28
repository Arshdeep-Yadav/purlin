import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { patchDiff } from './approvalDiff.js';

const root = path.resolve(import.meta.dirname, '../../../../');
const read = (relative: string) => fs.readFileSync(path.join(root, 'apps/desktop', relative), 'utf8');

describe('approval decision surface', () => {
  it('shows current and proposed values for each patch field', () => {
    const diff = patchDiff({ title: 'Old', priority: 2 }, JSON.stringify({ title: 'New', priority: 3 }));
    expect(diff.before).toContain('title: Old');
    expect(diff.after).toContain('title: New');
    expect(diff.before).toContain('priority: 2');
    expect(diff.after).toContain('priority: 3');
  });

  it('renders the invariant and a single primary approve action', () => {
    const app = read('src/renderer/App.tsx');
    expect(app).toContain('Nothing written yet');
    expect(app).toContain('patchDiff(');
    expect(app).toContain('className="primary"');
    expect(app).toContain('>Approve</button>');
    expect(app).toContain('Agents propose changes. Nothing is written until you approve it here.');
    expect(app).toContain('data-purlin-id={`approval-${approval.id}`}');
    const styles = read('src/renderer/app.css');
    expect(styles).toContain('.approval-diff');
  });
});
