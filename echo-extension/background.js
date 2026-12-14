// Opens this window's lobby with its name (from config.json, written by the
// launcher), keeps Gartic tabs muted and zoomed to fit, and relays chat
// messages from the launcher to the Gartic tab.

const configP = fetch(chrome.runtime.getURL('config.json')).then((r) => r.json());

async function openLobbyOnce() {
  const { opened } = await chrome.storage.session.get('opened');
  if (opened) return;
  await chrome.storage.session.set({ opened: true });

  const cfg = await configP;
  await chrome.storage.local.set({ name: cfg.name });

  const tabs = await chrome.tabs.query({});
  const blank = tabs.find((t) => !t.url || t.url === 'about:blank' || t.url.startsWith('chrome://'));
  if (blank) chrome.tabs.update(blank.id, { url: cfg.url, muted: true });
  else chrome.tabs.create({ url: cfg.url });
}
openLobbyOnce().catch((e) => console.error('open lobby failed', e));

// Every tab: muted (ads included). Gartic tabs: zoomed to fit the window.
async function fixTab(tab) {
  if (!tab.mutedInfo || !tab.mutedInfo.muted) chrome.tabs.update(tab.id, { muted: true }).catch(() => {});
  if (!tab.url || !tab.url.startsWith('https://gartic.io')) return;
  const { zoom } = await configP;
  if (!zoom) return;
  const current = await chrome.tabs.getZoom(tab.id).catch(() => null);
  if (current !== null && Math.abs(current - zoom) > 0.01) chrome.tabs.setZoom(tab.id, zoom).catch(() => {});
}
chrome.tabs.onCreated.addListener(fixTab);
chrome.tabs.onUpdated.addListener((_id, _info, tab) => fixTab(tab));
chrome.tabs.query({}).then((tabs) => tabs.forEach(fixTab));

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
