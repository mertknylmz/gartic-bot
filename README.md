# gartic-bot

A small Electron app that opens several Gartic.io players in **one window**. Each panel has its own private session (like a separate incognito window), so every panel is a different player. A message you type in the top bar is sent to the chat from all players at once.

## Features

- 1–15 players in a grid, all in one window
- Each player gets a random name from `names.txt`, or a numbered name like `Name1`, `Name2`, … from the optional Name box, typed into the name box automatically
- Each player also gets a random avatar (a different one per open player while any are left), picked through the game's own avatar list; open the list yourself to choose one by hand
- Type a message and press Enter: every player sends it, each after its own random delay (0 to **Delay** seconds, default 3; set 0 to send all at once)
- **⚠ Report drawer** button: every player reports the one who is drawing (the game's own ! button and its Yes), so the turn gets cancelled. Works once per turn; the drawer's own panel can't report
- **✎ button** on each panel: draws a picture on that player's turn, as black outlines or as a colour mosaic (see [Drawing from a picture](#drawing-from-a-picture))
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

## Drawing from a picture

When it's one of the players' turn to draw:

1. Pick one of the two words Gartic offers, in that player's panel.
2. Press the panel's **✎** button. A window opens.
3. Drop a picture into it, paste one (**Ctrl+V**, e.g. after "Copy image" in your browser) or press **Choose image…**.
4. The window shows the lines that will be drawn over a faint copy of the picture, and about how long drawing them takes. Frame the part you want: scroll to zoom, drag to move, double-click to see the whole picture again (handy for tall pictures, which otherwise come out small). Pick a **Style** (Mosaic is selected when the window opens):
   - **Edges**: the outlines in black with a thin pen. Move **Detail** to the right to keep softer edges and shorter lines, or to the left to keep only the main outlines.
   - **Mosaic**: the picture itself in colour, as a grid of squares painted with a thick pen, one colour after the other. Move **Detail** to the right to keep more colours (the squares get a bit bigger), or to the left for fewer colours and smaller squares; colours that look nearly the same are always joined. Gartic sends every pen stroke to its server and kicks a player who sends too many too fast, so a mosaic is kept to about 5 strokes a second, 320 strokes and 80 seconds (a turn is about 90), whatever the picture's size: the squares grow until it fits, neighbouring rows of a colour are painted in one zigzag stroke (cut into pieces of at most 900 px, as longer ones made the page lose its connection), and when the picture fills the whole board its most used colour is poured first with the bucket.
5. Press **Draw** (or Enter). The player draws at about hand speed, kept by the clock so the drawing takes as long as the window said. An Edges drawing is kept to about 45 seconds; when a picture has more lines than that, the least important ones (short, faint) are left out. While it draws, the panel's button shows **■**: press it to stop after the current line. While it draws, your own mouse over that panel is ignored, so it can't add stray lines.

The outlines are found on your computer with Canny edge detection, then traced into lines:

- a bilateral filter removes noise such as JPEG blocks while keeping edges sharp;
- Sobel filters run on the red, green and blue channels, so two colours of the same brightness still make an edge;
- the edge thresholds follow the picture's noise level, not only its strongest edge, so a soft but clear detail (a slightly darker spot on skin, an eye) is kept even in a picture with strong outlines;
- faint tails running off an edge into a flat area are cut, faint or zigzag lines (noise) are dropped, and small closed shapes are kept even when short;
- lines are simplified and their corners rounded, and the picture's own border is ignored.

Nothing is uploaded and no online service is used. Simple pictures on a white background, like clipart, icons or cartoons, work best. Photos give busy lines; lower **Detail** for those.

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
  renderer.js    Builds, adds and closes panels, fills in names, sends messages, draws
  edges.js       Turns a picture into pen lines (edge detection), for the ✎ button
  style.css      Styles
launcher.js      Older: separate browser windows
gartic-bots.js   Older: Playwright bots
echo-extension/  Browser extension used by launcher.js
```
