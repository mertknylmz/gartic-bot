// Opens this window's lobby with its name (from config.json, written by the
// launcher), then relays chat messages from the launcher to the Gartic tab.

async function openLobbyOnce() {
  const { opened } = await chrome.storage.session.get('opened');
  if (opened) return;
  await chrome.storage.session.set({ opened: true });

  const cfg = await fetch(chrome.runtime.getURL('config.json')).then((r) => r.json());
  await chrome.storage.local.set({ name: cfg.name });

  const tabs = await chrome.tabs.query({});
  const blank = tabs.find((t) => !t.url || t.url === 'about:blank' || t.url.startsWith('chrome://'));
  if (blank) chrome.tabs.update(blank.id, { url: cfg.url });
  else chrome.tabs.create({ url: cfg.url });
}
openLobbyOnce().catch((e) => console.error('open lobby failed', e));

let ws;
function connect() {
  ws = new WebSocket('ws://127.0.0.1:8765');
  ws.onmessage = async (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type !== 'say') return;
    const tabs = await chrome.tabs.query({ url: 'https://gartic.io/*' });
    for (const t of tabs) {
      chrome.tabs.sendMessage(t.id, msg).then((r) => r && ws.send(`log:${r}`), () => {});
    }
  };
  ws.onclose = () => setTimeout(connect, 2000);
}
connect();
// Regular traffic keeps the extension awake.
setInterval(() => ws && ws.readyState === 1 && ws.send('ping'), 20000);
