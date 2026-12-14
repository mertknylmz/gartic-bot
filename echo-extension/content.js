// Runs on Gartic pages: fills in this window's name, and types chat messages.

function setInputValue(el, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
  el.focus();
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// Fill the name box on the join screen once it appears.
(async () => {
  const { name } = await chrome.storage.local.get('name');
  if (!name) return;
  for (let t = 0; t < 60; t++) {
    const box = document.querySelector('.nick input[type="text"]');
    if (box && box.offsetParent) {
      if (box.value !== name) setInputValue(box, name);
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
})();

function findChat() {
  const boxes = [...document.querySelectorAll('input[type="text"], input:not([type]), textarea')]
    .filter((e) => e.offsetParent && !e.closest('.nick'));
  return boxes.find((e) => /chat|sohbet/i.test(e.placeholder || '')) || boxes[boxes.length - 1];
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'say') return;
  const chat = findChat();
  if (!chat) return reply('a window has no chat box yet (not in the room?)');

  setInputValue(chat, msg.text);
  const form = chat.closest('form');
  if (form) form.requestSubmit();
  else
    for (const type of ['keydown', 'keypress', 'keyup'])
      chat.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  reply();
});
