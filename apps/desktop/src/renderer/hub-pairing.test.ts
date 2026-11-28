import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');
const settings = () => fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/SettingsView.tsx'), 'utf8');

describe('team connection contract', () => {
  it('asks for a human identity instead of a device label', () => {
    const source = settings();
    expect(source).toContain('Your name or email');
    expect(source).toContain('you@example.com');
    expect(source).not.toContain('Device name');
    expect(source).not.toContain('This laptop');
  });

  it('connects in one step: save the URL, then pair with the code', () => {
    const source = settings();
    expect(source).toContain('Connect to team');
    expect(source).toContain('syncConfigure({ ...hub, enabled: true })');
    expect(source).not.toContain('Pairing token');
    expect(source).not.toContain('Save hub settings');
    expect(source).toContain('data-purlin-id="hub-pair"');
  });

  it('says the identity is not a sign-in', () => {
    expect(settings()).toContain('not a sign-in');
  });
});
