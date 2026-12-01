// Desktop shell for Early Bids Get Work: starts the same local server as `npm start`,
// on a free port of this computer only, and shows it in a window. No account, no cloud.
import { app, BrowserWindow, shell } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

// A second launch brings the first window forward instead of opening a second database user.
if (!app.requestSingleInstanceLock()) app.quit();

let server = null;
let win = null;

async function start() {
  const { loadConfig } = await import(pathToFileURL(join(root, 'dist/server/config.js')).href);
  const { startServer } = await import(pathToFileURL(join(root, 'dist/server/bootstrap.js')).href);
  const base = loadConfig({
    ...process.env,
    DATA_DIR: process.env.DATA_DIR || join(app.getPath('userData'), 'data'),
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_PASSWORD: '',
  });
  // Port 0 asks the system for any free port, so nothing clashes with other programs.
  server = await startServer({ ...base, port: 0 });
  if (process.env.EBGW_SMOKE) {
    const res = await fetch(`${server.url}/api/health`);
    console.log('SMOKE', res.status, server.url, base.dataDir);
    await server.stop();
    app.exit(res.ok ? 0 : 1);
    return;
  }
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 380, title: 'Early Bids Get Work', backgroundColor: '#f5f4ef' });
  win.setMenuBarVisibility(false);
  // Links to other sites (bid notices) open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  await win.loadURL(server.url);
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  void server?.stop();
});
app.whenReady().then(start).catch((err) => {
  console.error(err);
  app.exit(1);
});
