// Gartic Players: one window that holds several separate Gartic.io players.
// Each panel has its own private session (like separate incognito windows),
// so every panel is a different player.
//
// Run:  npm run app -- <lobby-link> [playerCount]
//       (or just "npm run app" and paste the link in the top bar)

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

// Non-empty lines of a text file in the project folder ([] if it is missing).
function readLines(file) {
  try {
    return fs
      .readFileSync(path.join(__dirname, '..', file), 'utf8')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

// Startup log, so a silent exit can be diagnosed (app/startup.log).
const logFile = path.join(__dirname, 'startup.log');
const log = (...a) => {
  try { fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${a.join(' ')}\n`); } catch {}
};
try { fs.writeFileSync(logFile, ''); } catch {}
log('main.js started, electron', process.versions.electron, 'args', JSON.stringify(process.argv));
process.on('uncaughtException', (e) => log('uncaughtException', e && e.stack));
app.on('child-process-gone', (_e, d) => log('child-process-gone', JSON.stringify(d)));
app.on('render-process-gone', (_e, _w, d) => log('render-process-gone', JSON.stringify(d)));
app.on('will-quit', () => log('will-quit'));

// The GPU process is the usual cause of Electron closing silently on Windows;
// this app doesn't need it.
app.disableHardwareAcceleration();

const args = process.argv.slice(2);
const link = args.find((a) => /^https?:\/\//i.test(a)) || '';
const count = parseInt(args.find((a) => /^\d+$/.test(a)) || '4', 10);

app.whenReady().then(() => {
  log('ready');
  const win = new BrowserWindow({
    width: 1600,
    height: 950,
    backgroundColor: '#0e1630',
    autoHideMenuBar: true,
    title: 'Gartic Players',
    webPreferences: { webviewTag: true, contextIsolation: true },
  });
  win.maximize();
  win.once('ready-to-show', () => log('window ready'));
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load', code, desc));
  win.loadFile(path.join(__dirname, 'index.html'), {
    query: { cfg: JSON.stringify({ link, count, names: readLines('names.txt'), chatter: readLines('chatter.txt') }) },
  });
});

app.on('window-all-closed', () => app.quit());
