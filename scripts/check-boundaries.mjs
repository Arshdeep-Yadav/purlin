import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Agent-enforceable package boundaries. A workspace package may import only
 * the @purlin packages it declares, and source may not introduce `any`.
 */
export function checkPackage(pkgDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const allowed = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
  const violations = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      const relative = path.relative(pkgDir, full).replace(/\\/g, '/');
      const text = fs.readFileSync(full, 'utf8');
      for (const match of text.matchAll(/from\s+['"](@purlin\/[a-z-]+)['"]/g)) {
        if (!allowed.has(match[1])) violations.push(`${relative}: undeclared import ${match[1]}`);
      }
      if (/(?::\s*any\b|\bas\s+any\b|\bany\[\])/.test(text)) violations.push(`${relative}: any type annotation`);
    }
  };
  const src = path.join(pkgDir, 'src');
  if (fs.existsSync(src)) walk(src);
  return violations;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = process.cwd();
  const violations = [];
  for (const group of ['apps', 'packages']) {
    const base = path.join(root, group);
    if (!fs.existsSync(base)) continue;
    for (const name of fs.readdirSync(base, { withFileTypes: true })) {
      if (!name.isDirectory() || !fs.existsSync(path.join(base, name.name, 'package.json'))) continue;
      violations.push(...checkPackage(path.join(base, name.name)).map((line) => `${group}/${name.name}: ${line}`));
    }
  }
  if (violations.length) {
    for (const line of violations) console.error(`FAIL  ${line}`);
    process.exit(1);
  }
  console.log('PASS  package boundaries and no any annotations');
}
