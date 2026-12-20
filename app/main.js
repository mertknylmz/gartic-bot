// Gartic Players: one window that holds several separate Gartic.io players.
// Each panel has its own private session (like separate incognito windows),
// so every panel is a different player.
//
// Run:  npm run app -- <lobby-link> [playerCount]
//       (or just "npm run app" and paste the link in the top bar)

const { app, BrowserWindow, session } = require('electron');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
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

// --- Ad blocking in the players' pages (EasyList-based ad + tracker lists) ---
// The lists are downloaded once and cached in app/adblock-engine.bin, so later
// starts work offline. Every player has its own session, made when its panel
// opens, so blocking is switched on for each new session as it appears.
const engineCache = path.join(__dirname, 'adblock-engine.bin');
const EXTRA_AD_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'googletagservices.com', 'googleadservices.com',
  'imasdk.googleapis.com', 'fundingchoicesmessages.google.com', 'adtrafficquality.google',
  'adinplay.com', 'venatusmedia.com', 'vntsm.com', 'vntsm.io', 'azerion.com',
  'adnxs.com', 'rubiconproject.com', 'casalemedia.com', 'pubmatic.com', 'criteo.com', '3lift.com',
  'adsrvr.org', '360yield.com', 'the-ozone-project.com', 'a-mo.net', 'richaudience.com', 'bids.ws',
  'id5-sync.com', 'id5-tech.io', 'creativecdn.com', 'affec.tv', 'atmtd.com', 'hyth.io', 'adform.net',
];
let blocker = null;
let firstBlocked = false;
const pendingSessions = [];
const BLOCKER_PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
function blockAds(s) {
  if (s === session.defaultSession) return; // the dashboard itself
  if (!blocker) return void pendingSessions.push(s);
  try {
    if (!firstBlocked) {
      // Also sets up the app-wide IPC handlers for hiding ad elements.
      blocker.enableBlockingInSession(s);
      firstBlocked = true;
      return;
    }
    // enableBlockingInSession registers those IPC handlers again for every
    // session and throws from the second one on, before it blocks anything,
    // so later sessions are hooked up here directly.
    s.registerPreloadScript({ type: 'frame', filePath: BLOCKER_PRELOAD });
    s.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, blocker.onHeadersReceived);
    s.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, blocker.onBeforeRequest);
  } catch (e) {
    log('adblock enable failed', e && e.message);
  }
}
app.on('session-created', blockAds);
const blockerReady = ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
  path: engineCache,
  read: fs.promises.readFile,
  write: fs.promises.writeFile,
})
  .then((b) => {
    // The lists let some ad hosts through (exceptions for Google's video ad SDK
    // and others); Gartic uses those, so block them outright.
    b.updateFromDiff({ added: EXTRA_AD_HOSTS.map((h) => `||${h}^$important`) });
    blocker = b;
    log('adblock ready');
    pendingSessions.splice(0).forEach(blockAds);
  })
  .catch((e) => log('adblock failed, ads will show', e && e.message));

app.whenReady().then(async () => {
  log('ready');
  // Wait for the blocker before the panels open, but never more than 5 s.
  await Promise.race([blockerReady, new Promise((r) => setTimeout(r, 5000))]);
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
