// Runs inside every player's page before Gartic's own scripts, and keeps our
// name in the nickname box (and picks its avatar).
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

// Picks avatar number `n` (Gartic has 0-36) the way a player would: the pencil
// button next to the avatar, that avatar in the list, then Confirm. Stops once
// the join screen shows it, or as soon as you open the avatar list yourself.
function pickAvatar(n) {
  if (window.__avatarPick) return;
  const shown = (e) => !!e && e.getClientRects().length > 0;
  let userPicked = false;
  document.addEventListener('click', (e) => {
    if (e.isTrusted && e.target.closest && e.target.closest('.selectAvatar, .chooseAvatar')) userPicked = true;
  }, true);
  window.__avatarPick = setInterval(() => {
    const current = document.querySelector('.infosUsers .user .avatar .av');
    if (userPicked || (current && current.classList.contains(`avt${n}`))) {
      clearInterval(window.__avatarPick);
      return;
    }
    const list = document.querySelector('.chooseAvatar');
    if (shown(list)) {
      const item = list.querySelectorAll('.avatars li')[n];
      if (!item) return;
      if (!item.classList.contains('selected')) return item.click();
      const ok = list.closest('.content') && list.closest('.content').querySelector('button.ic-yes');
      if (ok) ok.click();
      return;
    }
    const pencil = document.querySelector('button.selectAvatar');
    if (shown(pencil)) pencil.click();
  }, 300);
}

// After Play, Gartic plays its own video ad (served from gartic.io, so the ad
// blocker can't stop it) when its "prerollPlays" counter in localStorage is a
// multiple of 3, which includes 0 in every fresh panel. The counter only goes
// up when that video plays, so at 1 it never plays; with the AdinPlay ad also
// blocked, Play then goes straight into the room.
try {
  if ((parseInt(localStorage.getItem('prerollPlays'), 10) || 0) % 3 === 0) localStorage.setItem('prerollPlays', '1');
} catch {}

// Closes Gartic's pop-ups that only stand in the way:
// - the Rules window shown on joining a room: press its Confirm, so the
//   drawing screen shows right away;
// - fallback, should Gartic change how it picks the video ad: it shows a Skip
//   button after ~5 s, so press it as soon as it appears.
// Other pop-ups (like the "leave the room?" question) are left alone.
function autoClosePopups() {
  setInterval(() => {
    // #popUp is position: fixed, so offsetParent is always null: check its boxes.
    const shown = (e) => !!e && e.getClientRects().length > 0;
    const pop = document.getElementById('popUp');
    if (!shown(pop)) return;
    const rules = pop.querySelector('.contentPopup.rules');
    if (shown(rules)) {
      const confirm = rules.closest('.content').querySelector('button.ic-yes');
      if (shown(confirm)) confirm.click();
      return;
    }
    const skip = [...pop.querySelectorAll('button')].find((b) => shown(b) && /skip|atla|pular/i.test(b.textContent));
    if (skip) skip.click();
  }, 250);
}
contextBridge.executeInMainWorld({ func: autoClosePopups });

// The dashboard answers with this player's name and avatar number.
ipcRenderer.on('set-name', (_e, name, avatar) => {
  if (typeof name !== 'string' || !name) return;
  contextBridge.executeInMainWorld({ func: watchName, args: [name] });
  if (Number.isInteger(avatar) && avatar >= 0) contextBridge.executeInMainWorld({ func: pickAvatar, args: [avatar] });
});
ipcRenderer.sendToHost('need-name');
