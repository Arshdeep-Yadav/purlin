import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');

describe('zero-loading-screen contract', () => {
  it('never renders a spinner, skeleton or loading component', () => {
    const files = ['src/renderer/App.tsx', 'src/renderer/Board.tsx', 'src/renderer/AiPanel.tsx', 'src/renderer/SettingsView.tsx'];
    for (const file of files) {
      const source = fs.readFileSync(path.join(root, 'apps/desktop', file), 'utf8');
      expect(source).not.toMatch(/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i);
    }
  });

  it('has an instant route token and reduced-motion collapse', () => {
    const tokens = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/tokens.css'), 'utf8');
    expect(tokens).toMatch(/--m-route:\s*0ms/);
    const styles = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/app.css'), 'utf8');
    expect(styles).toContain('prefers-reduced-motion: reduce');
    expect(styles).toContain(':focus-visible');
  });
});
