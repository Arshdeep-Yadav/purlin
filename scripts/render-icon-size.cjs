const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const size = Number(process.argv[2] || 512);
const destination = path.resolve(process.argv[3] || '');
const svgPath = path.resolve(__dirname, '../assets/brand/purlin-app-icon.svg');
const svg = fs.readFileSync(svgPath, 'utf8');
const tmp = path.join(path.dirname(destination), `.icon-${size}.html`);
fs.writeFileSync(tmp, `<!doctype html><html><head><style>
  html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent}
  img{display:block;width:${size}px;height:${size}px}
</style></head><body><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`);

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: size, height: size,
    webPreferences: { offscreen: true, nodeIntegration: false },
  });
  await win.loadFile(tmp);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fs.writeFileSync(destination, (await win.capturePage()).toPNG());
  win.destroy();
  fs.rmSync(tmp, { force: true });
  app.quit();
}).catch((error) => {
  console.error('icon render failed', error);
  app.quit();
});
