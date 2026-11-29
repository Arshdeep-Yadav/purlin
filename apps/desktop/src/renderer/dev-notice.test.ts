import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');
const read = (relative: string) => fs.readFileSync(path.join(root, 'apps/desktop', relative), 'utf8');

describe('in-development warnings', () => {
  it('defines one quiet notice with a stable hook per area', () => {
    const notice = read('src/renderer/DevNotice.tsx');
    for (const area of ['agents', 'team', 'ai', 'chat']) {
      expect(notice).toContain(`'${area}'`);
      expect(notice).toContain('data-purlin-id={`dev-notice-${area}`}');
    }
    expect(notice).toContain('In development');
    expect(read('src/renderer/app.css')).toContain('.dev-notice');
  });

  it('appears on the agent, team and AI surfaces', () => {
    expect(read('src/renderer/App.tsx')).toContain('<DevNotice area="agents" />');
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('<DevNotice area="ai" />');
    expect(settings).toContain('<DevNotice area="team" />');
    expect(read('src/renderer/AssistantView.tsx')).toContain('<DevNotice area="ai" />');
  });
});
