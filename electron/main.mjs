// Desktop shell for Early Bids Get Work: starts the same local server as `npm start`,
// on a free port of this computer only, and shows it in a window. No account, no cloud.
import { app, BrowserWindow, Menu, Tray, nativeImage, shell } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

let server = null;
let win = null;
let tray = null;
let quitting = false;

// A second launch brings the first window forward instead of opening a second copy
// on the same data folder.
const first = app.requestSingleInstanceLock();
if (!first) app.quit();

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function buildTray() {
  const icon = nativeImage.createFromPath(join(root, 'build/icon.png')).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('Early Bids Get Work');
  const render = () =>
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Early Bids Get Work', click: showWindow },
        {
          label: 'Start when I sign in to this computer',
          type: 'checkbox',
          checked: app.getLoginItemSettings().openAtLogin,
          click: (item) => {
            app.setLoginItemSettings({ openAtLogin: item.checked });
            render();
          },
        },
        { type: 'separator' },
        { label: 'Quit (stops checking for bids)', click: () => app.quit() },
      ]),
    );
  render();
  tray.on('click', showWindow);
}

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
  // The same port every time keeps the window's saved preferences (theme, wizard step) between
  // launches; if another program holds it, port 0 asks the system for any free one.
  try {
    server = await startServer({ ...base, port: 47831 });
  } catch {
    server = await startServer({ ...base, port: 0 });
  }
  if (process.env.EBGW_SMOKE) {
    const res = await fetch(`${server.url}/api/health`);
    const page = await fetch(server.url);
    console.log('SMOKE', res.status, page.status, server.url, base.dataDir);
    await server.stop();
    app.exit(res.ok && page.ok ? 0 : 1);
    return;
  }
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    title: 'Early Bids Get Work',
    backgroundColor: '#f5f4ef',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  // Links to other sites (bid notices) open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // Closing the window keeps the app checking for bids in the tray; "Quit" in the tray stops it.
  win.on('close', (event) => {
    if (!quitting && tray) {
      event.preventDefault();
      win.hide();
    }
  });
  buildTray();
  await win.loadURL(server.url);
  // Started at sign-in: stay in the tray instead of opening a window.
  if (app.getLoginItemSettings().wasOpenedAtLogin) win.hide();
}

app.on('second-instance', showWindow);
app.on('before-quit', () => {
  quitting = true;
  void server?.stop();
});
if (first) {
  app.whenReady().then(start).catch((err) => {
    console.error(err);
    app.exit(1);
  });
}
