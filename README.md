# gartic-bot

A small Electron app that opens several Gartic.io players in **one window**. Each panel has its own private session (like a separate incognito window), so every panel is a different player. A message you type in the top bar is sent to the chat from all players at once.

## Features

- 1–15 players in a grid, all in one window
- Each player gets a random name from `names.txt`, or a numbered name like `Name1`, `Name2`, … from the optional Name box, typed into the name box automatically
- Each player also gets a random avatar (a different one per open player while any are left), picked through the game's own avatar list; open the list yourself to choose one by hand
- Type a message and press Enter: every player sends it, each after its own random delay (0 to **Delay** seconds, default 3; set 0 to send all at once)
- **⚠ Report drawer** button: every player reports the one who is drawing (the game's own ! button and its Yes), so the turn gets cancelled. Works once per turn; the drawer's own panel can't report
- The Rules window shown on joining a room is confirmed automatically
- **Grid / Single** button: show all players, or one player large
- Switch to a player from the tabs at the top or with a panel's ⤢ button
- ↻ button on each panel to reload it
- ✕ button on each panel: leaves the room with the game's own ✕ button (and confirms the exit), then closes the panel and its tab
- **+** tile at the end of the grid (and a **+** at the end of the tabs in Single view): opens one more player in the same lobby with the next free name
- Zoom slider for all panels
- Sound muted automatically
- Ads blocked in the panels (ad + tracker lists, downloaded on first start and cached in `app/adblock-engine.bin`); PLAY goes straight into the room without the video ad

## Requirements

- Windows, macOS or Linux
- [Node.js](https://nodejs.org/) 18 or newer (comes with npm)

## Installation

```powershell
git clone https://github.com/mertknylmz/gartic-bot.git
cd gartic-bot
npm install
```

`npm install` also downloads Electron, which can take a few minutes the first time.

## Name list (optional)

Create a file called `names.txt` in the project folder with **one name per line**:

```
Alex
Pixel_Master
Cat Hunter
```

- Names are shuffled and handed out without repeats.
- Gartic accepts at most 18 characters; longer names are cut off.
- If the file is missing or runs out of names, `Player1`, `Player2`, … are used.
- `names.txt` is not committed to git (it is in `.gitignore`).

## Chatter list (optional)

`chatter.txt` in the project folder holds short filler messages, **one per line** (e.g. `yazıyorum`, `tahmin ediyorum`, `hmm`). With **Random msgs** ticked in the top bar, each player first writes that many random lines from this list (the number next to the box, default 2), with a random 1–3 second pause between them, and then your message. Every player picks its own lines. Untick it to send only your message. Edit the file to change the lines; delete it or leave it empty to send only your message. Changes take effect the next time you run `npm start`.

## Running

```powershell
npm start
```

In the window that opens:

1. Paste the lobby link into the first box at the top (e.g. `https://gartic.io/ABC123`).
2. Enter the number of players in the box next to it (1–15).
3. Optional: type a name in the **Name** box (up to 14 characters). Players are then named `Name1`, `Name2`, `Name3`, … instead of using `names.txt`. Leave it empty to use `names.txt`.
4. Click **Start**.
5. Names are filled in automatically within a couple of seconds.
6. Click **PLAY** in each panel (and pass any "are you human" check yourself if one appears).
7. Type in the message box in the middle and press Enter: the message is sent from every player. Each player waits a random time between 0 and the **Delay** value (in seconds) before sending, so they don't all write at once.

Need another player later? Click the **+** tile after the last panel. To remove one, press that panel's **✕**; its name (or number) is free again for the next new player. Up to 15 players can be open at once.

You can also pass the link and the player count directly, and the players open right away:

```powershell
npm start -- https://gartic.io/ABC123 4
```

## Troubleshooting

| Problem | Fix |
| --- | --- |
| A panel's name stays `User1234` | Press that panel's ↻ button. |
| A panel is blank or stuck | Reload it with ↻. |
| I want to change a name by hand | Just type in the box; the automatic name stops for that panel as soon as you type. |
| The app doesn't open / closes right away | Check `app/startup.log`, which shows where it stopped. Try running `npm install` again. |

## Older launchers

The two approaches from before the Electron app are still here:

- **`npm run launcher -- <link> [count]`** (`launcher.js`): opens a separate browser window per player (with the `echo-extension` extension). You type messages in the terminal. Run `npm run setup` once first to download Chromium.
- **`node gartic-bots.js <link> [count] [name-prefix]`**: opens bots with Playwright and takes messages from the terminal. Set `HEADLESS=1` to hide the windows. Also needs `npm run setup` first.

## Project structure

```
app/
  main.js        Electron main process: opens the window, reads names.txt
  index.html     The interface
  renderer.js    Builds, adds and closes panels, fills in names, sends messages
  style.css      Styles
launcher.js      Older: separate browser windows
gartic-bots.js   Older: Playwright bots
echo-extension/  Browser extension used by launcher.js
```
