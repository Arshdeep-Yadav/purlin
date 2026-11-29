import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

describe('brand identity in the app', () => {
  it('ships a real rendered icon in the package', () => {
    expect(fs.existsSync(path.join(root, 'apps/desktop/build/app-icon.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'apps/desktop/build/app-icon.ico'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'apps/desktop/src/renderer/public/icon.png'))).toBe(true);
    const builder = read('apps/desktop/electron-builder.yml');
    expect(builder).toContain('icon: build/app-icon.ico');
    expect(builder).toContain('extraResources:');
    expect(builder).toContain('to: app-icon.ico');
  });

  it('uses the icon for windows and the browser tab', () => {
    const main = read('apps/desktop/src/main/index.ts');
    expect(main).toContain('icon: appIconPath()');
    expect(main).toContain('process.resourcesPath');
    expect(main).toContain("process.platform === 'win32'");
    expect(read('apps/desktop/src/renderer/index.html')).toContain('href="./icon.png"');
    expect(read('apps/desktop/src/renderer/App.tsx')).toContain('src="./icon.png"');
  });

  it('keeps a reproducible SVG-to-PNG render step', () => {
    const script = read('scripts/render-icon-size.cjs');
    expect(script).toContain('purlin-app-icon.svg');
    expect(script).toContain('capturePage');
    expect(read('scripts/render-app-icon.cjs')).toContain('writeIco');
  });
});
