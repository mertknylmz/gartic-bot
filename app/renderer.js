// Builds the player panels and sends your messages to every player's chat.

const cfg = JSON.parse(new URLSearchParams(location.search).get('cfg') || '{}');
const $ = (id) => document.getElementById(id);
const NAME_MAX = 18; // Gartic's name box limit

$('link').value = cfg.link || '';
$('count').value = cfg.count || 4;

let players = [];
let single = false;
let active = 0;

// --- Scripts that run inside a player's page ---
const sendScript = (text) => `(() => {
  const boxes = [...document.querySelectorAll('input[type="text"], input:not([type]), textarea')]
    .filter((e) => e.offsetParent && !e.closest('.nick'));
  const chat = boxes.find((e) => /chat|sohbet/i.test(e.placeholder || '')) || boxes[boxes.length - 1];
  if (!chat) return false;
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(chat), 'value').set;
  chat.focus();
  set.call(chat, ${JSON.stringify(text)});
  chat.dispatchEvent(new Event('input', { bubbles: true }));
  const form = chat.closest('form');
  if (form) form.requestSubmit();
  else for (const type of ['keydown', 'keypress', 'keyup'])
    chat.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  return true;
})()`;

// Presses the ✕ at the top right of the room, then confirms if Gartic asks.
const leaveScript = `(async () => {
  const vis = (s) => [...document.querySelectorAll(s)].find((e) => e.offsetParent);
  const exit = vis('#screenRoom #exit');
  if (!exit) return 'not-in-room';
  exit.click();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 150));
    const yes = vis('.ic-yes');
    if (yes) { yes.click(); break; }
    if (!document.querySelector('#screenRoom')) break;
  }
  return 'left';
})()`;

// Presses the game's "!" (report the drawing) button, then Yes in the question
// it opens. The button only works while someone else is drawing, once per turn.
const reportScript = `(async () => {
  const shown = (e) => !!e && e.getClientRects().length > 0;
  const btn = document.querySelector('button.denounce');
  if (!shown(btn)) return 'no-game';
  if (btn.disabled) return 'unavailable';
  btn.click();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 150));
    const yes = [...document.querySelectorAll('#popUp .contentPopup.confirm')]
      .map((c) => c.closest('.content').querySelector('button.ic-yes'))
      .find(shown);
    if (yes) { yes.click(); return 'reported'; }
  }
  return 'no-question';
})()`;

// Runs code in a player's page. A page that hasn't loaded yet makes
// executeJavaScript throw right away, so turn that into a normal failure.
async function run(view, code, fallback) {
  try {
    return await view.executeJavaScript(code);
  } catch {
    return fallback;
  }
}

// --- Panels ---
const MAX_PLAYERS = 15;
let link = '';
let sessionSeq = 0; // every player gets its own session, even ones added later
let namePool = [];
let prefix = ''; // optional name prefix from the top bar, fixed when Start is pressed

// The "+" tile at the end of the grid, and a "+" at the end of the tabs.
const addTile = document.createElement('button');
addTile.className = 'add-tile';
addTile.title = 'Add a player';
addTile.textContent = '+';
addTile.onclick = () => addPlayer();
const addTab = document.createElement('button');
addTab.className = 'add-tab';
addTab.title = 'Add a player';
addTab.textContent = '+';
addTab.onclick = () => addPlayer();

function shuffledNames() {
  const pool = [...(cfg.names || [])];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

// Next name from names.txt that no open player is using, else Player<N>.
// With a name prefix: the lowest free <prefix><N> (prefix is at most 14 chars).
function nextName() {
  const used = new Set(players.map((p) => p.name));
  if (prefix) {
    for (let k = 1; ; k++) if (!used.has(`${prefix}${k}`)) return `${prefix}${k}`;
  }
  while (namePool.length) {
    const name = namePool.shift().slice(0, NAME_MAX);
    if (!used.has(name)) return name;
  }
  for (let k = 1; ; k++) if (!used.has(`Player${k}`)) return `Player${k}`;
}

// A random Gartic avatar (0-36) that no open player has, if one is left.
const AVATAR_COUNT = 37;
function randomAvatar() {
  const used = new Set(players.map((p) => p.avatar));
  const free = [...Array(AVATAR_COUNT).keys()].filter((a) => !used.has(a));
  const pool = free.length ? free : [...Array(AVATAR_COUNT).keys()];
  return pool[Math.floor(Math.random() * pool.length)];
}

function layout() {
  const showAdd = !single && players.length < MAX_PLAYERS;
  const n = players.length + (showAdd ? 1 : 0);
  const cols = Math.ceil(Math.sqrt(n)) || 1;
  const rows = Math.ceil(n / cols) || 1;
  $('grid').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  $('grid').style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  document.body.classList.toggle('single', single);
  $('layout').textContent = single ? 'Single' : 'Grid';
  players.forEach((p, i) => {
    p.panel.classList.toggle('hidden', single && i !== active);
    p.tab.classList.toggle('active', i === active);
  });
  addTile.style.display = showAdd ? '' : 'none';
  addTab.disabled = players.length >= MAX_PLAYERS;
  $('grid').appendChild(addTile); // keep it last
  $('tabs').appendChild(addTab);
}

function show(i) {
  active = i;
  single = true;
  layout();
}

function createPlayer(name) {
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `<div class="bar"><span class="name"></span>
    <button class="big" title="Show only this player">⤢</button>
    <button class="reload" title="Reload">↻</button>
    <button class="leave" title="Leave the room with the game's ✕ and close this panel">✕</button></div>`;
  panel.querySelector('.name').textContent = name;

  const view = document.createElement('webview');
  // A fresh in-memory session per player, like a separate incognito window.
  view.setAttribute('partition', `gartic-${Date.now()}-${sessionSeq++}`);
  // Keeps our name in Gartic's name box from the start (see webview-preload.js).
  view.setAttribute('preload', new URL('webview-preload.js', location.href).href);
  view.setAttribute('src', link);
  panel.appendChild(view);
  $('grid').appendChild(panel);

  const tab = document.createElement('button');
  tab.textContent = name;
  $('tabs').appendChild(tab);

  // Panels can be closed, so look up the current position instead of keeping an index.
  const player = { name, avatar: randomAvatar(), panel, view, tab };
  const index = () => players.indexOf(player);
  tab.onclick = () => show(index());
  panel.querySelector('.big').onclick = () =>
    single && active === index() ? ((single = false), layout()) : show(index());
  panel.querySelector('.reload').onclick = () => view.reload();
  panel.querySelector('.leave').onclick = () => closePlayer(player);

  // The page's preload asks for its name and avatar as soon as the page starts loading.
  view.addEventListener('ipc-message', (e) => {
    if (e.channel === 'need-name') view.send('set-name', name, player.avatar);
  });
  view.addEventListener('dom-ready', () => {
    view.setAudioMuted(true);
    view.setZoomFactor(parseFloat($('zoom').value));
  });

  players.push(player);
  return player;
}

// Opens one more player in the same lobby, with the next free name.
function addPlayer() {
  if (!link) {
    $('status').textContent = 'Paste a lobby link and press Start first';
    return;
  }
  if (players.length >= MAX_PLAYERS) return;
  const player = createPlayer(nextName());
  if (single) active = players.length - 1; // show the new player
  $('msg').disabled = false;
  $('report').disabled = false;
  layout();
  $('status').textContent = `${player.name} added, ${players.length} players`;
}

// Leaves the room with the game's own ✕, then closes the panel and its tab.
async function closePlayer(player) {
  player.panel.querySelector('.leave').disabled = true;
  // A page that is still loading never answers, so don't wait more than 5 s.
  const r = await Promise.race([
    run(player.view, leaveScript, 'error'),
    new Promise((res) => setTimeout(() => res('timeout'), 5000)),
  ]);
  if (r === 'left') await new Promise((res) => setTimeout(res, 800)); // let the leave reach the server
  const i = players.indexOf(player);
  if (i < 0) return;
  players.splice(i, 1);
  player.panel.remove();
  player.tab.remove();
  if ((cfg.names || []).some((n) => n.slice(0, NAME_MAX) === player.name)) namePool.push(player.name); // reusable later
  if (active >= players.length) active = Math.max(0, players.length - 1);
  else if (active > i) active--;
  if (!players.length) {
    single = false;
    $('msg').disabled = true;
    $('report').disabled = true;
  }
  layout();
  $('status').textContent = `${player.name} closed, ${players.length} left`;
}

function start() {
  const value = $('link').value.trim();
  if (!/^https?:\/\//i.test(value)) {
    $('status').textContent = 'Paste a lobby link first';
    return;
  }
  link = value;
  const n = Math.max(1, Math.min(MAX_PLAYERS, parseInt($('count').value, 10) || 4));

  $('grid').innerHTML = '';
  $('tabs').innerHTML = '';
  players = [];
  namePool = shuffledNames();
  prefix = $('prefix').value.trim().slice(0, 14);
  for (let i = 0; i < n; i++) createPlayer(nextName());

  single = false;
  active = 0;
  layout();
  $('msg').disabled = false;
  $('report').disabled = false;
  $('status').textContent = `${n} players opened`;
}

// With "Random msgs" ticked, each player first writes that many random lines
// from chatter.txt ("tahmin ediyorum", "yazıyorum", …), with a short random
// pause between them, then your message. Unticked: only your message.
const GAP_MIN_MS = 1000; // pause between one player's messages
const GAP_MAX_MS = 3000;
const wait = (ms) => new Promise((res) => setTimeout(res, ms));

function chatterCount() {
  if (!$('chatterOn').checked) return 0;
  return Math.max(0, Math.min(20, parseInt($('chatterCount').value, 10) || 0));
}

function pickChatter(count) {
  const pool = [...(cfg.chatter || [])];
  const n = Math.min(pool.length, count);
  const picked = [];
  for (let i = 0; i < n; i++) picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return picked;
}

// Each player starts after its own random wait (0 to "Delay" seconds), so they
// don't all write at the same moment, then sends its chatter and your message.
async function sendAll(text) {
  const maxMs = Math.max(0, parseFloat($('delay').value) || 0) * 1000;
  const count = chatterCount();
  const targets = [...players];
  let done = 0;
  let ok = 0;
  $('status').textContent = `Sending… 0/${targets.length}`;
  await Promise.all(
    targets.map(async (p) => {
      await wait(Math.random() * maxMs);
      for (const line of pickChatter(count)) {
        if (!players.includes(p)) return; // closed while waiting
        await run(p.view, sendScript(line), false);
        await wait(GAP_MIN_MS + Math.random() * (GAP_MAX_MS - GAP_MIN_MS));
      }
      if (!players.includes(p)) return; // closed while waiting
      if (await run(p.view, sendScript(text), false)) ok++;
      done++;
      $('status').textContent = `Sending… ${done}/${targets.length}`;
    })
  );
  $('status').textContent = `Sent by ${ok}/${targets.length}`;
}

// Every player reports whoever is drawing now. The drawer's own panel and
// players that already reported this turn can't, and are just counted.
async function reportAll() {
  $('report').disabled = true;
  const results = await Promise.all(players.map((p) => run(p.view, reportScript, 'error')));
  const ok = results.filter((r) => r === 'reported').length;
  $('status').textContent = results.every((r) => r === 'no-game' || r === 'error')
    ? 'Report: no game running'
    : `Reported by ${ok}/${players.length}`;
  $('report').disabled = !players.length;
}

$('start').onclick = start;
$('report').onclick = reportAll;
// The count only matters while "Random msgs" is ticked.
$('chatterOn').addEventListener('change', () => ($('chatterCount').disabled = !$('chatterOn').checked));
$('link').addEventListener('keydown', (e) => e.key === 'Enter' && start());
$('prefix').addEventListener('keydown', (e) => e.key === 'Enter' && start());
$('msg').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const text = $('msg').value.trim();
  if (!text) return;
  $('msg').value = '';
  sendAll(text);
});
$('layout').onclick = () => {
  single = !single;
  layout();
};
$('zoom').addEventListener('input', () => {
  for (const p of players) try { p.view.setZoomFactor(parseFloat($('zoom').value)); } catch {} // not loaded yet
});

if (cfg.link) start();
