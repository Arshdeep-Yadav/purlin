import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkPackage } from './check-boundaries.mjs';

function fixture(source: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-gate-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: '@purlin/fixture', dependencies: { '@purlin/core': 'workspace:*' },
  }));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'index.ts'), source);
  return dir;
}

describe('package boundary gate', () => {
  it('rejects an undeclared workspace import and an any annotation', () => {
    const dir = fixture("import type { Actor } from '@purlin/db';\nconst value: any = {};\n");
    const violations = checkPackage(dir);
    expect(violations.some((line) => line.includes('undeclared import @purlin/db'))).toBe(true);
    expect(violations.some((line) => line.includes('any type annotation'))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('passes a declared import with no any annotation', () => {
    const dir = fixture("import type { Actor } from '@purlin/core';\nexport const actor: Actor | null = null;\n");
    expect(checkPackage(dir)).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
