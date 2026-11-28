import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { safePropose } from './safePropose';
import type { AiResult } from '../shared';

const proposal: AiResult = {
  text: 'Draft criteria',
  proposal: { kind: 'text' },
  redactions: 2,
  redactionKinds: ['email'],
  providerId: 'lmstudio',
  model: 'local-model',
  egress: false,
};

describe('safePropose', () => {
  it('returns the provider result on success', async () => {
    const outcome = await safePropose(() => Promise.resolve(proposal));
    expect(outcome).toEqual({ ok: true, value: proposal });
  });

  it('turns a resolved Result-shaped failure into a user-facing error', async () => {
    const outcome = await safePropose(() => Promise.resolve({
      ok: false, code: 'NO_PROVIDER', message: 'No provider configured',
    }));
    expect(outcome).toEqual({ ok: false, error: 'No provider configured' });
  });

  it('catches a thrown provider error', async () => {
    const outcome = await safePropose(() => Promise.reject(new Error('Provider offline')));
    expect(outcome).toEqual({ ok: false, error: 'Provider offline' });
  });

  it('catches a rejection carrying a Result-shaped failure', async () => {
    const outcome = await safePropose(() => Promise.reject({
      ok: false, code: 'EGRESS_DENIED', message: 'Cloud egress is disabled',
    }));
    expect(outcome).toEqual({ ok: false, error: 'Cloud egress is disabled' });
  });

  it('falls back to a readable message for an empty rejection', async () => {
    const outcome = await safePropose(() => Promise.reject(new Error('  ')));
    expect(outcome.ok).toBe(false);
    expect(outcome.ok === false && outcome.error.length).toBeGreaterThan(0);
  });
});

describe('AiPanel failure wiring', () => {
  const panel = fs.readFileSync(path.join(import.meta.dirname, 'AiPanel.tsx'), 'utf8');

  it('routes the propose button through safePropose', () => {
    expect(panel).toContain("from './safePropose'");
    expect(panel).toContain('const outcome = await safePropose(');
    expect(panel).not.toContain('await window.purlin.aiPropose');
    expect(panel).toContain('onClick={() => void propose(item.action)}');
  });

  it('renders a role=alert error and leaves the retry affordance intact', () => {
    expect(panel).toMatch(/\{failure && <div className="ai-error" role="alert">/);
    expect(panel).toMatch(/if \(!outcome\.ok\)[\s\S]{0,160}setFailure\(outcome\.error\)[\s\S]{0,120}return;/);
    expect(panel).toMatch(/if \(!outcome\.ok\)[\s\S]{0,500}finally \{[\s\S]{0,80}setBusy\(false\)/);
    expect(panel).toContain('disabled={busy}');
    expect(panel).toContain('${issue.title}');
    expect(panel).toContain('${issue.description}');
  });

  it('preserves egress badge, redaction counts and proposal-only behaviour', () => {
    expect(panel).toContain('onEgress(true)');
    expect(panel).toContain('result.redactions > 0');
    expect(panel).toContain("result.redactionKinds.join(', ')");
    expect(panel).toContain('proposal only');
  });

  it('clears egress in finally so the indicator is per call and never sticky', () => {
    expect(panel).toMatch(/try \{[\s\S]{0,900}onEgress\(true\)[\s\S]{0,500}finally \{[\s\S]{0,120}onEgress\(false\)/);
    expect(panel).not.toMatch(/onEgress\(true\)(?![\s\S]{0,800}onEgress\(false\))/);
  });

  it('no longer self-reports sensitivity from the renderer', () => {
    expect(panel).not.toContain("sensitivity: 'S1'");
  });
});

describe('main AI handler hardening', () => {
  const main = fs.readFileSync(path.join(import.meta.dirname, '../main', 'index.ts'), 'utf8');
  const assistant = fs.readFileSync(path.join(import.meta.dirname, 'AssistantView.tsx'), 'utf8');

  it('classifies context sensitivity in Main instead of trusting renderer labels', () => {
    expect(main).toContain('classifyRef(');
  });

  it('never silently substitutes a cloud provider with ollama', () => {
    expect(main).not.toMatch(/requested\.kind === 'cloud'[\s\S]{0,240}id === 'ollama'/);
  });

  it('does not auto-propose when aiPropose rejects', () => {
    expect(assistant).not.toContain('offlineFallback');
    expect(assistant).toMatch(/if \('ok' in result\)[\s\S]{0,420}Model unavailable|if \('ok' in result\)[\s\S]{0,420}result\.message/);
  });

  it('clears egress when a manage request settles', () => {
    expect(assistant).toMatch(/try \{[\s\S]{0,2400}aiPropose\('manageWithTools'[\s\S]{0,2200}finally \{[\s\S]{0,180}onEgress\(false\)/);
  });
});
