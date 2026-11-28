import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');

function read(relative: string): string {
  return fs.readFileSync(path.join(root, 'apps/desktop', relative), 'utf8');
}

const NOTE = 'Custom providers call the URL you enter. Local providers must use loopback. Cloud calls need explicit opt-in and show the egress badge.';

describe('custom provider settings contract', () => {
  it('renders the form fields, add hook, and the exact safety note', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('<h2>Custom providers</h2>');
    expect(settings).toContain('data-purlin-id="custom-provider-label"');
    expect(settings).toContain('data-purlin-id="custom-provider-kind"');
    expect(settings).toContain('<option value="local">Local</option>');
    expect(settings).toContain('<option value="cloud">Cloud</option>');
    expect(settings).toContain('data-purlin-id="custom-provider-base-url"');
    expect(settings).toContain('data-purlin-id="custom-provider-model"');
    expect(settings).toContain('data-purlin-id="custom-provider-add"');
    expect(settings).toContain('Add provider');
    expect(settings).toContain(NOTE);
  });

  it('fetches custom providers on mount alongside the other settings calls', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('window.purlin.customProviders()');
    const mount = settings.slice(settings.indexOf('Promise.all(['), settings.indexOf(']).then('));
    expect(mount).toContain('window.purlin.aiStatus()');
    expect(mount).toContain('window.purlin.customProviders()');
    expect(settings).toContain('setCustomProviders(custom ?? [])');
  });

  it('wires add and remove to the exact bridge APIs and removes by id', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('window.purlin.addCustomProvider(');
    expect(settings).toContain('window.purlin.removeCustomProvider(');
    expect(settings).toContain('data-purlin-id={`custom-provider-remove-${provider.id}`}');
    expect(settings).toContain('removeProvider(provider.id)');
    const removeHandler = settings.slice(settings.indexOf('const removeProvider'), settings.indexOf('return ('));
    expect(removeHandler).toContain('window.purlin.removeCustomProvider(id)');
  });

  it('shows configured state from aiStatus and a key input for cloud providers', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('status.find(');
    expect(settings).toMatch(/configured/);
    expect(settings).toContain('data-purlin-id={`custom-provider-key-${provider.id}`}');
    expect(settings).toContain('window.purlin.aiConfigure(provider.id,');
  });

  it('validates label, URL and model next to the fields and surfaces main errors via fail', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('Label is required');
    expect(settings).toContain('URL must start');
    expect(settings).toContain('Model is required');
    expect(settings).toContain('className="field-error"');
    const handlers = settings.slice(settings.indexOf('const refreshCustomProviders'), settings.indexOf('return ('));
    expect(handlers).toContain('fail(error)');
    expect(handlers).toMatch(/catch \(error\) \{/);
  });

  it('keeps each built-in cloud key in its own input', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('builtinKeys');
    expect(settings).toContain('builtinKeys[provider.id]');
    expect(settings).not.toContain('value={apiKey}');
  });

  it('gives a first-time user a concrete path from provider to Guide', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('Connect a model in three steps');
    expect(settings).toContain('ollama pull');
    expect(settings).toContain('Guide');
    expect(settings).toContain('className="provider-guide"');
    expect(settings).toContain('className="field-hint"');
    const styles = read('src/renderer/app.css');
    expect(styles).toContain('.provider-guide li');
    expect(styles).toContain('var(--font-mono)');
    expect(styles).toContain('var(--text-secondary)');
  });

  it('stays zero-loading and keeps the existing settings hooks intact', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).not.toMatch(/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i);
    expect(settings).not.toContain('Skeleton');
    for (const hook of ['data-purlin-id="recipe-save"', 'data-purlin-id="hub-pair"', 'data-purlin-id="schema-ok"']) {
      expect(settings).toContain(hook);
    }
  });

  it('styles the form with existing brand tokens', () => {
    const styles = read('src/renderer/app.css');
    expect(styles).toContain('.field-error');
    expect(styles).toContain('.custom-provider-form');
    expect(styles).toContain('var(--danger');
    expect(styles).toContain('var(--border-control)');
  });
});
