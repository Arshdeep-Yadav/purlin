import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');
const read = (relative: string) => fs.readFileSync(path.join(root, 'apps/desktop', relative), 'utf8');

describe('integrations surface', () => {
  it('offers all four integrations with stable hooks', () => {
    const source = read('src/renderer/IntegrationsView.tsx');
    for (const kind of ['mail', 'chat', 'github', 'transcribe']) {
      expect(source).toContain(`data-purlin-id="integration-${kind}"`);
      expect(source).toContain(`data-purlin-id="integration-${kind}-save"`);
      expect(source).toContain(`save('${kind}')`);
    }
    expect(read('src/renderer/SettingsView.tsx')).toContain('<IntegrationsView />');
  });

  it('keeps secrets in Main and shows the egress promise', () => {
    const source = read('src/renderer/IntegrationsView.tsx');
    expect(source).toContain('integrationKey(kind, secret)');
    expect(source).toContain('data-purlin-id="integration-transcribe-key-save"');
    expect(source).toContain('OS keychain');
    expect(source).toContain('egress badge');
  });

  it('wires the egress event into the shell badge', () => {
    expect(read('src/renderer/App.tsx')).toContain('window.purlin.onEgress?.(setEgress)');
    expect(read('src/preload/index.ts')).toContain("ipcRenderer.on('egress'");
  });
});
