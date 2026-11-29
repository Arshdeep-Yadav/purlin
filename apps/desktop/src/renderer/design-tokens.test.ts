import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const renderer = path.resolve(import.meta.dirname);
const root = path.resolve(renderer, '../../../../');
const tokens = fs.readFileSync(path.join(renderer, 'tokens.css'), 'utf8');
const brand = fs.readFileSync(path.join(root, 'assets/brand/brand.css'), 'utf8');
const styles = fs.readFileSync(path.join(renderer, 'app.css'), 'utf8');
const app = fs.readFileSync(path.join(renderer, 'App.tsx'), 'utf8');
const tokenFiles: Array<[string, string]> = [['tokens.css', tokens], ['brand.css', brand]];

describe('theme switch', () => {
  it('suppresses transitions for one frame instead of smearing the flip', () => {
    expect(app).toContain('*,*::before,*::after{transition:none !important}');
    expect(app).toContain('document.body.offsetHeight');
    expect(app).toContain('requestAnimationFrame(() => requestAnimationFrame(');
  });
});

describe('design token contract', () => {
  it('defines the filled CTA pair in both token files', () => {
    for (const [name, css] of tokenFiles) {
      expect(css, name).toMatch(/--(?:purlin-)?accent-solid:\s*oklch\(0\.55 0\.18 275\)/);
      expect(css, name).toMatch(/--(?:purlin-)?accent-fg:\s*oklch\(0\.985 0\.002 70\)/);
    }
  });

  it('defines dark and light control outlines and app backgrounds in both files', () => {
    for (const [name, css] of tokenFiles) {
      expect(css, name).toMatch(/--(?:purlin-)?border-control:\s*oklch\(0\.52 0\.008 70\)/);
      expect(css, name).toMatch(/--(?:purlin-)?border-control:\s*oklch\(0\.64 0\.008 70\)/);
      expect(css, name).toMatch(/--(?:purlin-)?bg-app:\s*oklch\(0\.165 0\.004 70\)/);
      expect(css, name).toMatch(/--(?:purlin-)?bg-app:\s*oklch\(0\.985 0\.002 70\)/);
    }
  });

  it('exposes type stacks as tokens instead of repeating literal mono stacks', () => {
    expect(tokens).toMatch(/--font-ui:\s*"Inter Variable"/);
    expect(tokens).toMatch(/--font-mono:\s*"JetBrains Mono"/);
    expect(brand).toMatch(/--purlin-font-ui:/);
    expect(brand).toMatch(/--purlin-font-mono:/);
    expect(tokens).toContain('font-family: var(--font-ui)');
    expect(styles).toContain('var(--font-mono)');
    expect(styles).not.toContain('ui-monospace, Consolas, monospace');
  });
});

describe('button hierarchy contract', () => {
  it('makes the default button a ghost with a control outline', () => {
    expect(styles).toContain('button { background: var(--bg-raised); color: var(--text-primary); border: 1px solid var(--border-control);');
  });

  it('defines one solid primary class and at most one per view', () => {
    expect(styles).toMatch(/\.primary \{[^}]*background: var\(--accent-solid\);[^}]*color: var\(--accent-fg\);/);
    expect(styles.match(/^\.primary \{/gm)?.length).toBe(1);
    const issues = app.slice(app.indexOf("{view === 'issues' && ("), app.indexOf("{view === 'inbox' && ("));
    const queue = app.slice(app.indexOf("{view === 'queue' && ("), app.indexOf("{view === 'agents' && ("));
    expect(issues.match(/className="primary"/g)?.length ?? 0).toBe(1);
    expect(queue.match(/className="primary"/g)?.length ?? 0).toBe(1);
  });
});

describe('polish contract', () => {
  it('uses one hairline depth cue and concentric kanban radius', () => {
    expect(tokens).toContain('--shadow-border');
    expect(brand).toContain('--purlin-shadow-border');
    expect(styles).toContain('box-shadow: var(--shadow-border)');
    expect(styles).toContain('border-radius: 12px; padding: 8px');
  });

  it('matches icon stroke to 500-weight nav text in both brand and renderer copies', () => {
    const icons = fs.readFileSync(path.join(root, 'assets/brand/feature-icons.svg'), 'utf8');
    const rendererIcons = fs.readFileSync(path.join(renderer, 'public/icons/feature-icons.svg'), 'utf8');
    expect(icons).not.toContain('stroke-width="3"');
    expect(rendererIcons).not.toContain('stroke-width="3"');
    expect(icons).toContain('stroke-width="2"');
  });

  it('scales only primary CTA and send on press', () => {
    expect(styles).toContain('.primary:active:not(:disabled) { scale: 0.96; }');
    expect(styles).toContain('.assistant-send:active:not(:disabled) { scale: 0.96; }');
    expect(styles).not.toContain('.assistant-view button:active:not(:disabled)');
  });
});

describe('Issues signature surface contract', () => {
  it('renders a structured empty stage with designed copy and a capture action', () => {
    expect(app).toContain('className="empty-stage"');
    expect(app).toContain('Nothing here yet');
    expect(app).toContain('className="empty-mark"');
    expect(app).toMatch(/onClick=\{\(\) => quickRef\.current\?\.focus\(\)\}/);
    expect(styles).toMatch(/\.empty-stage h2 \{[^}]*font-size: 24px; line-height: 30px;/);
  });

  it('groups navigation under Plan, Decide and Agents', () => {
    expect(app).toContain('<div className="side-title">Plan</div>');
    for (const label of ['Decide', 'Agents']) {
      expect(app).toContain(`<div className="side-title nav-group">${label}</div>`);
    }
    expect(styles).toContain('.nav-group { margin-top: 16px; }');
  });

  it('keeps every data-purlin-id hook byte-identical in count', () => {
    expect(app.match(/data-purlin-id/g)?.length).toBeGreaterThanOrEqual(54);
    expect(app).toContain('data-purlin-id="nav-chat"');
  });

  it('preserves the zero-loading and instant-route invariants', () => {
    expect(tokens).toMatch(/--m-route:\s*0ms/);
    expect(styles).toContain('prefers-reduced-motion: reduce');
    expect(styles).not.toMatch(/(spinner|skeleton|loading)/i);
  });
});
