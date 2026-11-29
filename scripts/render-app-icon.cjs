const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
// Electron's Node entry exports the binary path; inside the worker it is the API.
const electron = require(path.join(root, 'apps/desktop/node_modules/electron'));
const out = path.join(root, 'apps/desktop/build');
fs.mkdirSync(out, { recursive: true });
const worker = path.join(__dirname, 'render-icon-size.cjs');

/** Vista+ ICO: a directory of PNG-compressed images. */
function writeIco(entries, destination) {
  const header = Buffer.alloc(6 + entries.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach((entry, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(entry.size === 256 ? 0 : entry.size, at);
    header.writeUInt8(entry.size === 256 ? 0 : entry.size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(entry.png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += entry.png.length;
  });
  fs.writeFileSync(destination, Buffer.concat([header, ...entries.map((entry) => entry.png)]));
}

const render = (size, name) => {
  const destination = path.join(out, name);
  execFileSync(electron, [worker, String(size), destination], { stdio: 'inherit' });
  return fs.readFileSync(destination);
};

const sizes = [16, 32, 48, 64, 128, 256];
const entries = sizes.map((size) => ({ size, png: render(size, `.icon-${size}.png`) }));
render(512, 'app-icon.png');
writeIco(entries, path.join(out, 'app-icon.ico'));
for (const size of sizes) fs.rmSync(path.join(out, `.icon-${size}.png`), { force: true });
console.log(`rendered app-icon.png and app-icon.ico (${sizes.join(',')}px)`);
