import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../../');

function read(relative: string): string {
  return fs.readFileSync(path.join(root, 'apps/desktop', relative), 'utf8');
}

describe('loop recipes settings', () => {
  it('renders recipe history with stable save and activate hooks and no spinners', () => {
    const settings = read('src/renderer/SettingsView.tsx');
    expect(settings).toContain('Loop recipes');
    expect(settings).toContain('data-purlin-id="recipe-save"');
    expect(settings).toContain('data-purlin-id={`recipe-activate-${');
    expect(settings).toContain('window.purlin.recipes()');
    expect(settings).toContain('window.purlin.saveRecipe(');
    expect(settings).toContain('window.purlin.activateRecipe(');
    expect(settings).toMatch(/recipe\.version/);
    expect(settings).toMatch(/recipe\.status/);
    expect(settings).not.toMatch(/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i);
  });

  it('wires recipe IPC through main, preload and the shared API', () => {
    const main = read('src/main/index.ts');
    const bridge = read('src/preload/bridge.ts');
    const shared = read('src/shared.ts');
    for (const channel of ['recipe:list', 'recipe:save', 'recipe:activate']) {
      expect(main).toContain(`handle('${channel}'`);
      expect(bridge).toContain(`'${channel}'`);
    }
    expect(bridge).toContain('recipes:');
    expect(bridge).toContain('saveRecipe:');
    expect(bridge).toContain('activateRecipe:');
    expect(shared).toContain('recipes(): Promise<LoopRecipe[]>');
    expect(shared).toContain('saveRecipe(input: RecipeSaveInput)');
    expect(shared).toContain('activateRecipe(id: string)');
  });
});
