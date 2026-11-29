const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'assets/brand/purlin-app-icon.svg'), 'utf8');
const out = path.join(root, 'apps/desktop/build');
fs.mkdirSync(out, { recursive: true });

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 512, height: 512,
    webPreferences: { offscreen: true, nodeIntegration: false },
  });
  const html = `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;width:512px;height:512px;overflow:hidden;background:transparent}
    img{display:block;width:512px;height:512px}
  </style></head><body><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const image = await win.capturePage();
  fs.writeFileSync(path.join(out, 'app-icon.png'), image.toPNG());
  console.log(`rendered ${path.join(out, 'app-icon.png')}`);
  win.destroy();
  app.quit();
});
