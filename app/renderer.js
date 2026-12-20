// Builds the player panels and sends your messages to every player's chat.

const cfg = JSON.parse(new URLSearchParams(location.search).get('cfg') || '{}');
const $ = (id) => document.getElementById(id);
const NAME_MAX = 18; // Gartic's name box limit

$('link').value = cfg.link || '';
$('count').value = cfg.count || 1;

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

// Draws a plan: groups of lines, each group with its own pen colour, pen
// size, speed and pause before each line (see imageToPlan in edges.js). Lines
// are lists of [x, y] points in Gartic's 767x448 board coordinates.
//
// The pen is used the way a mouse would: press on the board, move, let go.
// Gartic listens for the press on #events and for moves and the release on
// the whole page, and reads the position from clientX/clientY against the
// board's on-screen box. It lets you draw while #events shows the crosshair
// cursor, so that is how "your turn" is checked, also between lines. Colour
// and size are set with Gartic's own colour picker and size slider.
//
// While it draws, real mouse events in this page are blocked: a real mouse
// moving over the board would otherwise add straight lines to the drawing.
// Setting window.__drawStop stops it after the current line.
const PIECE_PX = 250; // longest piece of line drawn without lifting the pen
const drawScript = (plan) => `(async () => {
  const board = document.querySelector('#canvas #events');
  const canvas = [...document.querySelectorAll('#canvas #drawing canvas')].pop();
  if (!board || !canvas || !canvas.getClientRects().length) return 'no-board';
  const myTurn = () => board.style.cursor === 'crosshair';
  if (!myTurn()) return 'not-your-turn';
  if (window.__drawing) return 'busy';
  window.__drawing = true;
  window.__drawStop = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const block = (e) => { if (e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); } };
  const types = ['mousedown', 'mousemove', 'mouseup', 'click'];
  types.forEach((t) => window.addEventListener(t, block, true));
  const setInput = (el, value) => {
    if (!el || el.value === String(value)) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const fire = (target, type, [x, y], buttons) => {
    const r = canvas.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, view: window, button: 0, buttons,
      clientX: r.left + (x * r.width) / 767, clientY: r.top + (y * r.height) / 448,
    }));
  };
  // Selects Gartic's bucket (toolbar item #op7), clicks once inside each area,
  // then selects the pen (#op0) again. The bucket fills on mousedown.
  const clickTool = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return false;
    el.click();
    return true;
  };
  let bucketOn = false;
  const bucketFill = async (group) => {
    if (!bucketOn) {
      if (!clickTool(${JSON.stringify(BUCKET_TOOL)})) return 'no-bucket';
      bucketOn = true;
      await sleep(rand(200, 350));
    }
    setInput(document.getElementById('colorRangeInput'), group.color);
    await sleep(rand(300, 600));
    for (const point of group.points) {
      if (window.__drawStop || !myTurn()) return 'stopped';
      await sleep(rand(120, 260));
      fire(board, 'mousedown', point, 1);
      fire(document, 'mouseup', point, 0);
    }
    return 'ok';
  };
  let fillResult = 'ok';
  let lastUp = 0; // when the last stroke ended (see group.gap)
  try {
    for (const group of ${JSON.stringify(plan)}) {
      if (window.__drawStop || !myTurn()) return 'stopped';
      if (group.type === 'fill') {
        fillResult = await bucketFill(group);
        if (fillResult === 'stopped') return 'stopped';
        continue;
      }
      if (bucketOn) {
        // Lines after a fill (the mosaic pours its background first) need the pen back.
        clickTool(${JSON.stringify(PEN_TOOL)});
        bucketOn = false;
        await sleep(rand(150, 300));
      }
      setInput(document.querySelector('.size input[name="size"]'), group.size);
      setInput(document.getElementById('colorRangeInput'), group.color);
      await sleep(group.mosaic ? rand(120, 250) : rand(300, 600)); // a moment to "pick" the colour
      // The pen moves in steps of at most group.step px (4 unless the group
      // says otherwise) at about group.speed board pixels a
      // second (each line a little faster or slower), with a short random
      // pause before each line. The pace is kept by the clock, not by fixed
      // waits: the page's own work for every move takes time too, and fixed
      // waits made drawings take twice as long as planned. Long lines are
      // lifted and put down again every ${PIECE_PX} px (or group.piece), as Gartic redraws a
      // whole line on every move and slows down on long ones.
      for (const line of group.lines) {
        if (window.__drawStop || !myTurn()) return 'stopped';
        await sleep(rand(group.pause[0], group.pause[1]));
        // group.gap (ms): the least time from one stroke's end to the next
        // one's. Gartic sends a stroke to its server when it ends, so this
        // caps the strokes a second. The time this stroke takes to draw counts
        // too: a long stroke draws on without waiting, only short ones wait.
        if (group.gap) {
          let len = 0;
          for (let i = 1; i < line.length; i++) len += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
          await sleep(lastUp + group.gap * rand(1, 1.25) - (len / group.speed) * 1000 - performance.now());
        }
        const speed = group.speed * rand(0.85, 1.15);
        const t0 = performance.now();
        let travelled = 0, piece = 0, at = line[0];
        fire(board, 'mousedown', at, 1);
        if (line.length === 1) fire(document, 'mousemove', [at[0] + 0.5, at[1]], 1); // a dot
        for (let i = 1; i < line.length; i++) {
          const [x0, y0] = at, [x1, y1] = line[i];
          const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / (group.step || 4)));
          const step = Math.hypot(x1 - x0, y1 - y0) / steps;
          for (let s = 1; s <= steps; s++) {
            const p = [x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps];
            fire(document, 'mousemove', p, 1);
            travelled += step;
            piece += step;
            if (piece >= (group.piece || ${PIECE_PX})) {
              fire(document, 'mouseup', p, 0);
              fire(board, 'mousedown', p, 1);
              piece = 0;
            }
            const ahead = t0 + (travelled / speed) * 1000 - performance.now();
            if (ahead > 1) await sleep(ahead);
            else if (s % 8 === 0) await sleep(0); // behind: still let the page breathe
          }
          at = line[i];
        }
        fire(document, 'mouseup', at, 0);
        lastUp = performance.now();
      }
    }
    return fillResult === 'no-bucket' ? 'done-no-bucket' : 'done';
  } finally {
    if (bucketOn) clickTool(${JSON.stringify(PEN_TOOL)});
    types.forEach((t) => window.removeEventListener(t, block, true));
    window.__drawing = false;
  }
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
    <button class="draw" title="Draw a picture on the board (on this player's turn)">✎</button>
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
  panel.querySelector('.draw').onclick = () => (player.drawing ? stopDrawing(player) : openDrawBox(player));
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
  const n = Math.max(1, Math.min(MAX_PLAYERS, parseInt($('count').value, 10) || 1));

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

// --- Draw from an image ---
// A panel's ✎ opens this window: drop, paste or choose a picture, see the
// lines that will be drawn, frame it (scroll to zoom, drag to move,
// double-click to fit), pick a Style (outlines or a colour mosaic), set
// Detail, press Draw. Everything runs here,
// nothing is uploaded anywhere.
let drawFor = null; // the player the window is open for
let drawImg = null;
let drawView = null; // where the picture sits on the board (see fitView in edges.js)
let drawPlan = []; // groups of lines, each with its pen colour and size (see imageToPlan in edges.js)
let previewTimer = null;

function openDrawBox(player) {
  drawFor = player;
  $('drawTitle').textContent = `Draw on ${player.name}'s board`;
  $('drawBox').classList.remove('hidden');
  if (drawImg) updatePreview(); // keep the last picture, handy for a retry
}

function closeDrawBox() {
  $('drawBox').classList.add('hidden');
  drawFor = null;
}

function loadDrawImage(file) {
  if (!file || !/^image\//.test(file.type)) return;
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(img.src);
    drawImg = img;
    drawView = fitView(img);
    updatePreview();
  };
  img.onerror = () => ($('drawInfo').textContent = "Can't read this image");
  img.src = URL.createObjectURL(file);
}

// The picture faintly under the lines, so you can see what you frame. While
// you zoom or drag (quick), only the picture is shown and the lines follow
// once you stop for a moment, as finding them takes a few hundred ms.
function updatePreview(quick) {
  const ctx = $('drawPreview').getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 767, 448);
  $('drawHint').style.display = drawImg ? 'none' : '';
  if (!drawImg) return;
  const v = drawView;
  ctx.globalAlpha = quick ? 0.5 : 0.18;
  ctx.drawImage(drawImg, v.x, v.y, drawImg.naturalWidth * v.s, drawImg.naturalHeight * v.s);
  ctx.globalAlpha = 1;
  clearTimeout(previewTimer);
  if (quick) {
    previewTimer = setTimeout(() => updatePreview(false), 250);
    return;
  }
  const style = $('drawStyle').value;
  $('drawFillLabel').style.display = style === 'mosaic' ? 'none' : '';
  const fill = style !== 'mosaic' && ($('drawFill').checked || EDGE_BUCKET_FILL);
  drawPlan = imageToPlan(drawImg, style, parseInt($('drawDetail').value, 10), drawView, fill);
  if (style === 'mosaic') {
    // The mosaic covers the picture, so show it on clean white, as the board will look.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 767, 448);
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const group of drawPlan) {
    if (group.type === 'fill' && group.mosaic) {
      // The mosaic's background: one bucket click pours it over the whole board.
      ctx.fillStyle = group.color;
      ctx.fillRect(0, 0, 767, 448);
      continue;
    }
    if (group.type === 'fill') {
      // Mark where the bucket will click, in the colour it will use.
      ctx.fillStyle = group.color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      for (const [x, y] of group.points) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      continue;
    }
    ctx.strokeStyle = group.color;
    ctx.lineWidth = group.size;
    for (const line of group.lines) {
      ctx.beginPath();
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (line.length === 1) ctx.lineTo(line[0][0] + 0.5, line[0][1]);
      ctx.stroke();
    }
  }
  const lines = drawPlan.reduce((n, g) => n + g.lines.length, 0);
  const colours = style === 'mosaic' ? `, ${drawPlan.length} colours` : '';
  const fills = drawPlan.reduce((n, g) => n + (g.type === 'fill' ? g.points.length : 0), 0);
  const fillInfo = fill ? `, ${fills} fills` : '';
  $('drawInfo').textContent = `${lines} lines${colours}${fillInfo}, about ${Math.ceil(planTime(drawPlan))} s to draw`;
  $('drawGo').disabled = !lines;
}

const DRAW_RESULTS = {
  done: 'drawing finished',
  'done-no-bucket': "drawing finished, but Gartic's bucket tool was not found, so nothing was filled",
  stopped: 'drawing stopped',
  'not-your-turn': "it's not this player's turn to draw",
  'no-board': 'no drawing board (not in a game?)',
  busy: 'already drawing',
  error: "couldn't draw (page not ready?)",
};

async function drawOn(player, plan) {
  const btn = player.panel.querySelector('.draw');
  player.drawing = true;
  btn.classList.add('drawing');
  btn.textContent = '■';
  btn.title = 'Stop drawing';
  $('status').textContent = `${player.name}: drawing…`;
  const r = await run(player.view, drawScript(plan), 'error');
  player.drawing = false;
  btn.classList.remove('drawing');
  btn.textContent = '✎';
  btn.title = "Draw a picture on the board (on this player's turn)";
  $('status').textContent = `${player.name}: ${DRAW_RESULTS[r] || r}`;
}

function stopDrawing(player) {
  run(player.view, 'window.__drawStop = true', null);
}

$('drawPick').onclick = () => $('drawFile').click();
$('drawFile').addEventListener('change', () => {
  loadDrawImage($('drawFile').files[0]);
  $('drawFile').value = '';
});
$('drawDetail').addEventListener('input', () => drawImg && updatePreview(true));
$('drawStyle').addEventListener('change', () => drawImg && updatePreview());
$('drawFill').addEventListener('change', () => drawImg && updatePreview());

// Framing in the preview: scroll to zoom around the pointer, drag to move,
// double-click to show the whole picture again.
const preview = $('drawPreview');
const boardPoint = (e) => {
  const r = preview.getBoundingClientRect();
  return [((e.clientX - r.left) * 767) / r.width, ((e.clientY - r.top) * 448) / r.height];
};
preview.addEventListener('wheel', (e) => {
  if (!drawImg) return;
  e.preventDefault();
  const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  const [bx, by] = boardPoint(e);
  drawView = { s: drawView.s * f, x: bx - (bx - drawView.x) * f, y: by - (by - drawView.y) * f };
  updatePreview(true);
}, { passive: false });
let dragFrom = null;
preview.addEventListener('mousedown', (e) => {
  if (drawImg) dragFrom = boardPoint(e);
});
document.addEventListener('mousemove', (e) => {
  if (!dragFrom) return;
  const [bx, by] = boardPoint(e);
  drawView = { ...drawView, x: drawView.x + bx - dragFrom[0], y: drawView.y + by - dragFrom[1] };
  dragFrom = [bx, by];
  updatePreview(true);
});
document.addEventListener('mouseup', () => (dragFrom = null));
preview.addEventListener('dblclick', () => {
  if (!drawImg) return;
  drawView = fitView(drawImg);
  updatePreview(true);
});
$('drawCancel').onclick = closeDrawBox;
$('drawGo').onclick = () => {
  const player = drawFor;
  closeDrawBox();
  if (player && players.includes(player) && drawPlan.length) drawOn(player, drawPlan);
};
// A file dropped anywhere else would make the window open that file instead of the app.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());
const drop = $('drawDrop');
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  loadDrawImage([...e.dataTransfer.files].find((f) => /^image\//.test(f.type)));
});
document.addEventListener('paste', (e) => {
  if ($('drawBox').classList.contains('hidden')) return;
  const item = [...e.clipboardData.items].find((i) => /^image\//.test(i.type));
  if (item) loadDrawImage(item.getAsFile());
});
document.addEventListener('keydown', (e) => {
  if ($('drawBox').classList.contains('hidden')) return;
  if (e.key === 'Escape') closeDrawBox();
  if (e.key === 'Enter' && !$('drawGo').disabled) $('drawGo').click();
});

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
