// Runs inside every player's page before Gartic's own scripts, and keeps our
// name in the nickname box.
//
// Starting here instead of with <webview>.executeJavaScript matters: that one
// waits until the page has fully loaded (ads, images...), which can take
// 20-40 s, while the box is already on screen after ~2 s.
//
// The watcher itself runs in the page's own JavaScript world: set from this
// preload's isolated world, the box shows our name but Gartic's React state
// never sees it, so the player would still join as User####.

const { ipcRenderer, contextBridge, webFrame } = require('electron');

// Gartic's side ad (a 160x600 slot) sticks out past the right edge when a panel
// is narrow, which puts a horizontal scroll bar under the page. The ad blocker
// removes most ads; this hides the ad slots and sideways scrolling regardless.
webFrame.insertCSS(`
  html, body { overflow-x: hidden !important; }
  [id^="gartic-io_"], [id^="google_ads_iframe"] { display: none !important; }
`);

// Keeps `name` in the box. Gartic puts its own User#### name there whenever it
// (re)draws the box, which can be long after load when an ad plays first, so
// the watcher never gives up. It stops for good once you type in the box.
function watchName(name) {
  if (window.__nameWatch) return;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  let userEdited = false;
  let scrolled = false;
  let observer = null;
  const check = () => {
    if (userEdited) {
      clearInterval(window.__nameWatch);
      observer.disconnect();
      return;
    }
    const box = document.querySelector('.nick input[type="text"]');
    if (!box || !box.offsetParent) return;
    if (box.value !== name) {
      set.call(box, name);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const play = document.querySelector('button.ic-playHome');
    if (play && !scrolled) {
      play.scrollIntoView({ block: 'center', inline: 'nearest' });
      scrolled = true;
    }
  };
  document.addEventListener('keydown', (e) => {
    if (e.isTrusted && e.target.closest && e.target.closest('.nick')) userEdited = true;
  }, true);
  // React instantly when Gartic adds or redraws the box...
  observer = new MutationObserver(check);
  observer.observe(document, { childList: true, subtree: true });
  // ...and poll often, since a value Gartic sets in code fires no DOM mutation.
  window.__nameWatch = setInterval(check, 100);
  check();
}

// After Play, Gartic plays its own video ad (served from gartic.io, so the ad
// blocker can't stop it) when its "prerollPlays" counter in localStorage is a
// multiple of 3, which includes 0 in every fresh panel. The counter only goes
// up when that video plays, so at 1 it never plays; with the AdinPlay ad also
// blocked, Play then goes straight into the room.
try {
  if ((parseInt(localStorage.getItem('prerollPlays'), 10) || 0) % 3 === 0) localStorage.setItem('prerollPlays', '1');
} catch {}

// Fallback, should Gartic change how it picks the video: it shows a Skip
// button after ~5 s, so press it as soon as it appears.
function autoSkipAds() {
  setInterval(() => {
    // #popUp is position: fixed, so offsetParent is always null: check its boxes.
    const shown = (e) => e.getClientRects().length > 0;
    const pop = document.getElementById('popUp');
    if (!pop || !shown(pop)) return;
    const skip = [...pop.querySelectorAll('button')].find((b) => shown(b) && /skip|atla|pular/i.test(b.textContent));
    if (skip) skip.click();
  }, 250);
}
contextBridge.executeInMainWorld({ func: autoSkipAds });

// The dashboard answers with this player's name.
ipcRenderer.on('set-name', (_e, name) => {
  if (typeof name !== 'string' || !name) return;
  contextBridge.executeInMainWorld({ func: watchName, args: [name] });
});
ipcRenderer.sendToHost('need-name');
