// gartic-bots.js
// Joins a Gartic.io lobby with several bots and echoes whatever you type into the chat.
//
// Setup (once):  npm install   then   npm run setup
// Run:           npm start -- <lobby-link> [botCount] [namePrefix]
//                e.g. npm start -- https://gartic.io/ABC123 4 Bot
//
// Bot windows are visible by default. Gartic shows an ad and sometimes a
// Cloudflare "verify you are human" check before joining: the script skips the
// ad for you, but if a check appears, tick it yourself in that bot's window.
//
// Then type a message in the terminal and press Enter: every bot sends it.
// Type /quit to close all bots.  Set HEADLESS=1 to hide the windows.

const { chromium } = require('playwright');
const readline = require('readline');

const [, , link, countArg = '3', prefix = 'Bot'] = process.argv;
if (!link) {
  console.log('Usage: npm start -- <lobby-link> [botCount] [namePrefix]');
  process.exit(1);
}

const COUNT = Math.max(1, parseInt(countArg, 10) || 3);
const HEADLESS = process.env.HEADLESS === '1';
const JOIN_TIMEOUT_MS = 180000; // time allowed for ad + any human check

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bots = [];

// Finds the in-game chat box: prefer one whose placeholder mentions chat,
// otherwise any visible text box that is not the nickname field.
async function findChat(page) {
  const handle = await page.evaluateHandle(() => {
    const visible = [...document.querySelectorAll('input[type="text"], input:not([type]), textarea')]
      .filter((e) => e.offsetParent && !e.closest('.nick'));
    return (
      visible.find((e) => /chat|sohbet/i.test(e.placeholder || '')) ||
      visible[visible.length - 1] ||
      null
    );
  });
  const el = handle.asElement();
  return el || null;
}

async function joinBot(browser, i) {
  const name = `${prefix}${i + 1}`;
  const context = await browser.newContext({ locale: 'en-US' }); // own cookies = separate player
  const page = await context.newPage();

  console.log(`… ${name}: opening lobby`);
  await page.goto(link, { waitUntil: 'domcontentloaded' });

  const nick = page.locator('.nick input[type="text"], input[type="text"]').first();
  await nick.waitFor({ timeout: 30000 });
  await nick.fill(name);
  await page.locator('button.ic-playHome, button:has-text("Play")').first().click();
  console.log(`… ${name}: clicked Play, waiting for ad / check`);

  let warnedCheck = false;
  const deadline = Date.now() + JOIN_TIMEOUT_MS;
  while (Date.now() < deadline) {
    // Skip the pre-game ad when its Skip button shows up.
    const skip = page.locator('button:has-text("Skip")').first();
    if (await skip.isVisible().catch(() => false)) {
      await skip.click().catch(() => {});
    }

    // Human-verification check: leave it to the person.
    const check = page.locator('iframe[src*="challenges.cloudflare.com"]').first();
    if (!warnedCheck && (await check.isVisible().catch(() => false))) {
      console.log(`⚠ ${name}: a "verify you are human" check is showing. Complete it in that window.`);
      warnedCheck = true;
    }

    // Joined once the nickname screen is gone and a chat box exists.
    const stillOnJoin = await page.locator('.nick').first().isVisible().catch(() => false);
    if (!stillOnJoin && (await findChat(page))) {
      console.log(`✔ ${name} joined`);
      return { name, page, context };
    }
    await sleep(1000);
  }
  await context.close();
  throw new Error('did not get into the room in time');
}

async function sendAll(text) {
  for (const bot of bots) {
    try {
      const chat = await findChat(bot.page);
      if (!chat) throw new Error('chat box not found');
      await chat.fill(text);
      await chat.press('Enter');
    } catch (e) {
      console.log(`✖ ${bot.name} couldn't send: ${e.message.split('\n')[0]}`);
    }
    await sleep(250);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: HEADLESS });

  for (let i = 0; i < COUNT; i++) {
    try {
      bots.push(await joinBot(browser, i));
    } catch (e) {
      console.log(`✖ ${prefix}${i + 1} failed to join: ${e.message.split('\n')[0]}`);
    }
    await sleep(1500);
  }

  if (!bots.length) {
    console.log('No bots joined.');
    await browser.close();
    process.exit(1);
  }

  console.log(`\n${bots.length} bot(s) in the lobby. Type a message and press Enter (/quit to exit).`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  rl.on('line', async (line) => {
    const text = line.trim();
    if (!text) return;
    if (text === '/quit') return rl.close();
    await sendAll(text);
  });

  rl.on('close', async () => {
    await browser.close();
    process.exit(0);
  });
})();
