// launcher.js
// Opens several ordinary browser windows on a Gartic.io lobby, each with its own
// profile (= a separate player). Each window gets a random name from names.txt,
// typed into the name box for you. YOU click Play and pass any check in each window.
// After that, whatever you type in this terminal is sent to the chat in every window.
//
// Run:  npm start -- <lobby-link> [windowCount]
//       e.g. npm start -- https://gartic.io/ABC123 4
// Type /quit to stop the relay (close the windows yourself).

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { WebSocketServer } = require('ws');
const { chromium } = require('playwright'); // only used to find the browser it installed

const [, , link, countArg = '3'] = process.argv;
if (!link) {
  console.log('Usage: npm start -- <lobby-link> [windowCount]');
  process.exit(1);
}
const COUNT = Math.max(1, parseInt(countArg, 10) || 3);
const PORT = 8765;
const EXT = path.join(__dirname, 'echo-extension');
const BROWSER = process.env.BROWSER_PATH || chromium.executablePath();
const NAME_MAX = 18; // Gartic's name box limit

// --- Names: random picks from names.txt (one per line), no repeats ---
const namesFile = path.join(__dirname, 'names.txt');
let pool = fs.existsSync(namesFile)
  ? fs.readFileSync(namesFile, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  : [];
if (!pool.length) console.log('names.txt is empty or missing, using Player1, Player2, ...');
for (let i = pool.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1));
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
let fallback = 0;
const nextName = () => (pool.length ? pool.pop() : `Player${++fallback}`).slice(0, NAME_MAX);

// --- Local relay the extension in each window connects to (chat only) ---
const clients = new Set();
const wss = new WebSocketServer({ host: '127.0.0.1', port: PORT });
wss.on('connection', (ws) => {
  clients.add(ws);
  console.log(`✔ a window connected (${clients.size} connected)`);
  ws.on('close', () => clients.delete(ws));
  ws.on('message', (m) => {
    const s = m.toString();
    if (s.startsWith('log:')) console.log(`  ${s.slice(4)}`);
  });
});

// --- Grid layout: tile the windows across the main screen ---
function screenArea() {
  try {
    const out = execSync(
      'powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; $a=[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea; \"$($a.X) $($a.Y) $($a.Width) $($a.Height)\""',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    const [x, y, w, h] = out.split(/\s+/).map(Number);
    if (w > 0 && h > 0) return { x, y, w, h };
  } catch {}
  return { x: 0, y: 0, w: 1920, h: 1040 };
}
const area = screenArea();
const cols = Math.ceil(Math.sqrt(COUNT));
const rows = Math.ceil(COUNT / cols);
const cellW = Math.floor(area.w / cols);
const cellH = Math.floor(area.h / rows);
// Shrink page content so the whole join screen (incl. Play) fits each window.
// ~170px goes to the tab strip, address bar and banner; Gartic needs ~1300x900.
// Override with ZOOM=1 (no zoom) or e.g. ZOOM=0.7.
const fit = Math.min(cellW / 1300, (cellH - 170) / 900, 1);
const ZOOM = process.env.ZOOM || Math.max(0.33, fit).toFixed(2);

// --- Each window gets its own copy of the extension with its lobby link and name ---
for (let i = 0; i < COUNT; i++) {
  const profile = path.join(__dirname, 'profiles', `player${i + 1}`);
  const extCopy = path.join(__dirname, 'profiles', 'ext', `player${i + 1}`);
  fs.rmSync(extCopy, { recursive: true, force: true });
  fs.cpSync(EXT, extCopy, { recursive: true });
  const name = nextName();
  fs.writeFileSync(path.join(extCopy, 'config.json'), JSON.stringify({ url: link, name, zoom: Number(ZOOM) }));
  console.log(`• window ${i + 1}: "${name}"`);

  spawn(
    BROWSER,
    [
      `--user-data-dir=${profile}`,
      `--load-extension=${extCopy}`,
      '--no-first-run',
      '--mute-audio', // all player windows start muted
      '--no-default-browser-check',
      '--new-window',
      `--window-position=${area.x + (i % cols) * cellW},${area.y + Math.floor(i / cols) * cellH}`,
      `--window-size=${cellW},${cellH}`,
      'about:blank', // the extension opens the lobby
    ],
    { stdio: 'ignore', detached: true }
  ).unref();
}

console.log(`Opening ${COUNT} window(s). In each one, click Play and pass the check.`);
console.log('Then type a message here and press Enter to send it from every window. /quit to stop.\n');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  if (text === '/quit') return rl.close();
  const msg = JSON.stringify({ type: 'say', text });
  for (const ws of clients) if (ws.readyState === 1) ws.send(msg);
  if (!clients.size) console.log('No windows connected yet.');
});
rl.on('close', () => {
  wss.close();
  process.exit(0);
});
