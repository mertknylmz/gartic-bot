// Runs inside every player's page before Gartic's own scripts, and keeps our
// name in the nickname box. Gartic puts its own User#### name there whenever it
// (re)draws the box, which can be long after load when an ad plays first, so
// the watcher never gives up. It stops for good once you type in the box.
//
// Starting here instead of with executeJavaScript matters: executeJavaScript
// waits until the page has fully loaded (ads, images...), which can take
// 20-40 s, while the box is already on screen after ~2 s.

const { ipcRenderer } = require('electron');

const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
let name = null;
let userEdited = false;
let scrolled = false;
let timer = null;
let observer = null;

function check() {
  if (userEdited) {
    clearInterval(timer);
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
    play.scrollIntoView({ block: 'center' });
    scrolled = true;
  }
}

function startWatch() {
  if (timer) return;
  document.addEventListener('keydown', (e) => {
    if (e.isTrusted && e.target.closest && e.target.closest('.nick')) userEdited = true;
  }, true);
  // React instantly when Gartic adds or redraws the box...
  observer = new MutationObserver(check);
  observer.observe(document, { childList: true, subtree: true });
  // ...and poll often, since a value Gartic sets in code fires no DOM mutation.
  timer = setInterval(check, 100);
  check();
}

// The dashboard answers with this player's name.
ipcRenderer.on('set-name', (_e, n) => {
  if (typeof n !== 'string' || !n) return;
  name = n;
  startWatch();
});
ipcRenderer.sendToHost('need-name');
