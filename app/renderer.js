// Builds the player panels and sends your messages to every player's chat.

const cfg = JSON.parse(new URLSearchParams(location.search).get('cfg') || '{}');
const $ = (id) => document.getElementById(id);
const NAME_MAX = 18; // Gartic's name box limit

$('link').value = cfg.link || '';
$('count').value = cfg.count || 4;

let players = [];
let single = false;
let active = 0;

function pickNames(n) {
  const pool = [...(cfg.names || [])];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return Array.from({ length: n }, (_, i) => (pool[i] || `Player${i + 1}`).slice(0, NAME_MAX));
}

// --- Scripts that run inside a player's page ---
// Installs a watcher inside the page that keeps our name in the box. Gartic
// puts its own User#### name there whenever it (re)draws the box, which can be
// long after load when an ad plays first, so the watcher never gives up. It
// stops for good once you type in the box yourself.
const fillNameScript = (name) => `(() => {
  if (window.__nameWatch) return 'already';
  const name = ${JSON.stringify(name)};
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  let userEdited = false;
  let scrolled = false;
  document.addEventListener('keydown', (e) => {
    if (e.isTrusted && e.target.closest && e.target.closest('.nick')) userEdited = true;
  }, true);
  window.__nameWatch = setInterval(() => {
    if (userEdited) return clearInterval(window.__nameWatch);
    const box = document.querySelector('.nick input[type="text"]');
    if (!box || !box.offsetParent) return;
    if (box.value !== name) {
      set.call(box, name);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const play = document.querySelector('button.ic-playHome');
    if (play && !scrolled) { play.scrollIntoView({ block: 'center' }); scrolled = true; }
  }, 500);
  return 'installed';
})()`;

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

// --- Panels ---
function layout() {
  const n = players.length;
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols) || 1;
  $('grid').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  $('grid').style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  document.body.classList.toggle('single', single);
  $('layout').textContent = single ? 'Single' : 'Grid';
  players.forEach((p, i) => p.panel.classList.toggle('hidden', single && i !== active));
  [...$('tabs').children].forEach((b, i) => b.classList.toggle('active', i === active));
}

function show(i) {
  active = i;
  single = true;
  layout();
}

// Leaves the room with the game's own ✕, then closes the panel and its tab.
async function closePlayer(player) {
  player.panel.querySelector('.leave').disabled = true;
  const r = await player.view.executeJavaScript(leaveScript).catch(() => 'error');
  if (r === 'left') await new Promise((res) => setTimeout(res, 800)); // let the leave reach the server
  const i = players.indexOf(player);
  if (i < 0) return;
  players.splice(i, 1);
  player.panel.remove();
  player.tab.remove();
  if (active >= players.length) active = Math.max(0, players.length - 1);
  else if (active > i) active--;
  if (!players.length) {
    single = false;
    $('msg').disabled = true;
  }
  layout();
  $('status').textContent = `${player.name} closed, ${players.length} left`;
}

function start() {
  const link = $('link').value.trim();
  if (!/^https?:\/\//i.test(link)) {
    $('status').textContent = 'Paste a lobby link first';
    return;
  }
  const n = Math.max(1, Math.min(15, parseInt($('count').value, 10) || 4));
  const names = pickNames(n);
  const run = Date.now();

  $('grid').innerHTML = '';
  $('tabs').innerHTML = '';
  players = names.map((name, i) => {
    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.innerHTML = `<div class="bar"><span class="name"></span>
      <button class="big" title="Show only this player">⤢</button>
      <button class="reload" title="Reload">↻</button>
      <button class="leave" title="Leave the room with the game's ✕ and close this panel">✕</button></div>`;
    panel.querySelector('.name').textContent = name;

    const view = document.createElement('webview');
    // A fresh in-memory session per player, like a separate incognito window.
    view.setAttribute('partition', `gartic-${run}-${i}`);
    view.setAttribute('src', link);
    panel.appendChild(view);
    $('grid').appendChild(panel);

    const tab = document.createElement('button');
    tab.textContent = name;
    $('tabs').appendChild(tab);

    // Panels can be closed, so look up the current position instead of keeping i.
    const player = { name, panel, view, tab };
    const index = () => players.indexOf(player);
    tab.onclick = () => show(index());
    panel.querySelector('.big').onclick = () =>
      single && active === index() ? ((single = false), layout()) : show(index());
    panel.querySelector('.reload').onclick = () => view.reload();
    panel.querySelector('.leave').onclick = () => closePlayer(player);

    view.addEventListener('dom-ready', async () => {
      view.setAudioMuted(true);
      view.setZoomFactor(parseFloat($('zoom').value));
      // Retry until the page accepts the watcher (it can be busy during an ad).
      for (let t = 0; t < 30; t++) {
        const r = await view.executeJavaScript(fillNameScript(name)).catch(() => 'error');
        if (r !== 'error') break;
        await new Promise((res) => setTimeout(res, 1000));
      }
    });

    return player;
  });

  single = false;
  active = 0;
  layout();
  $('msg').disabled = false;
  $('status').textContent = `${n} players opened`;
}

async function sendAll(text) {
  const results = await Promise.all(
    players.map((p) => p.view.executeJavaScript(sendScript(text)).catch(() => false))
  );
  const ok = results.filter(Boolean).length;
  $('status').textContent = `Sent by ${ok}/${players.length}`;
}

$('start').onclick = start;
$('link').addEventListener('keydown', (e) => e.key === 'Enter' && start());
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
  for (const p of players) p.view.setZoomFactor(parseFloat($('zoom').value));
});

if (cfg.link) start();
