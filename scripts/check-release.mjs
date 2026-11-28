import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const results = [];
const check = (name, ok) => {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
};

const html = read('apps/desktop/out/renderer/index.html');
check('renderer CSP present', html.includes('Content-Security-Policy') && html.includes("script-src 'self'"));

const bundleDir = 'apps/desktop/out/renderer/assets';
const bundles = fs.readdirSync(path.join(root, bundleDir)).filter((name) => name.endsWith('.js'));
const bundleText = bundles.map((name) => read(`${bundleDir}/${name}`)).join('\n');
check('no API-key-shaped strings in renderer bundle', !/sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}/.test(bundleText));
check('no eval in renderer bundle', !/\beval\(/.test(bundleText));

const gitignore = read('.gitignore');
check('.env gitignored', gitignore.split('\n').some((line) => line.trim() === '.env'));

const svgs = fs.readdirSync(path.join(root, 'assets/brand')).filter((name) => name.endsWith('.svg'));
const svgText = svgs.map((name) => read(`assets/brand/${name}`)).join('\n');
check('brand SVGs have no scripts or external refs', !/<script|href="(?!#)/i.test(svgText));

const src = ['apps/desktop/src/renderer/App.tsx', 'apps/desktop/src/renderer/Board.tsx'].map(read).join('\n');
check('no loading selectors in renderer source', !/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i.test(src));

const policy = read('docs/08-OPENSOURCE-POLICY.md');
check('fair-source SPDX documented', policy.includes('FSL-1.1-ALv2'));

const failed = results.filter((item) => !item.ok).length;
if (failed) {
  console.error(`\n${failed} release gate(s) failed.`);
  process.exit(1);
}
console.log('\nAll release gates passed.');
