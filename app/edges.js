// Turns a picture into a drawing plan for Gartic's board, all on this computer
// (no online service). Two styles:
//
// "edges": the outlines, in black with a thin pen. Canny edge detection, then
// the edge pixels are traced into lines:
//
//   0. bilateral filter              (removes noise such as JPEG blocks, keeps edges sharp)
//   1. Gaussian blur on red, green, blue (less noise, fewer tiny edges)
//   2. Sobel filters, strongest channel (how fast the colour changes: the edges)
//   3. non-maximum suppression       (edges 1 pixel thin)
//   4. two thresholds + hysteresis   (keep strong edges, and weak ones touching them);
//      the thresholds follow the picture's noise, not only its strongest edge,
//      so a soft but clear detail (a slightly darker spot on skin) still counts
//   5. trace connected edge pixels into lines; trim weak tails, drop lines that
//      are weak or zigzag (noise in flat areas), keep small closed shapes
//      (eyes, spots) even when short; simplify and round the lines
//
// "mosaic": the picture itself, in colour, as a grid of squares. The colours
// are reduced to a few (k-means), each square painted with a thick pen in its
// colour, row by row, one colour after the other (lightest first). White
// squares are left out, as the board is white already.
//
// A plan is a list of groups: { color, size, speed, pause, lines }, drawn in
// order with that pen colour and size (see drawScript in renderer.js).
// Everything works at the board's own size, BOARD_W x BOARD_H, so lines come
// back in Gartic's coordinates.

const BOARD_W = 767; // Gartic's drawing board, in its own coordinates
const BOARD_H = 448;
const PEN_PX_PER_S = 764; // how fast the bot moves the pen (see drawScript in renderer.js)
const LINE_PAUSE_S = 0.0685; // its average pause before each line
const MAX_SECONDS = 20.6; // longest drawing; a Gartic turn lasts well over that
const EDGE_PEN = 2; // pen size for outlines (Gartic's slider: 1-50)
const MOSAIC_PX_PER_S = 1308; // painting the squares: a brush moves faster than a pencil
const MOSAIC_PAUSE_MS = [9, 27]; // between rows
const COLOUR_SWITCH_S = 0.45; // picking another colour
const MOSAIC_SECONDS = 22.9;

// Edges only: bucket fill after the outlines. Off unless the drawing window's
// "Bucket fill" box is ticked, or this is set to true to turn it on by default.
let EDGE_BUCKET_FILL = false;
const FILL_GAP_PX = 14; // join a line's end to its start when they are this close
const FILL_MIN_AREA = 120; // skip enclosed areas smaller than this many pixels
const FILL_MAX = 20; // at most this many bucket clicks, largest areas first
const FILL_CLICK_S = 0.35; // estimated time of one bucket click
// Gartic.io toolbar: li#op0 is the pen, li#op7 is the bucket (tool type 7 calls "balde").
const BUCKET_TOOL = '#tools li#op7';
const PEN_TOOL = '#tools li#op0';

// The whole plan for a picture in the chosen style ("edges" or "mosaic").
// fill: edges only, add bucket fills after the outlines (defaults to EDGE_BUCKET_FILL).
function imageToPlan(img, style, detail, view = fitView(img), fill = EDGE_BUCKET_FILL) {
  if (style === 'mosaic') return imageToMosaic(img, detail, view);
  let lines = imageToStrokes(img, detail, view);
  if (!lines.length) return [];
  const plan = [{ color: '#000000', size: EDGE_PEN, speed: PEN_PX_PER_S, pause: [36, 101], lines }];
  if (!fill) return plan;
  lines = closeContours(lines);
  plan[0].lines = lines;
  return plan.concat(bucketFillPlan(img, lines, view));
}

// Joins the end of a line back to its start when the two are close, so a
// nearly closed outline becomes closed and a bucket fill stays inside it.
// Lines whose ends are far apart are left open: joining them would draw a
// long straight line across the picture.
function closeContours(lines) {
  return lines.map((line) => {
    if (line.length < 3) return line;
    const a = line[0], b = line[line.length - 1];
    const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (gap > 0.5 && gap <= FILL_GAP_PX && length(line) > gap * 3) return [...line, [a[0], a[1]]];
    return line;
  });
}

// Bucket fills for the areas enclosed by the outlines, coloured from the picture.
// Areas that reach the edge of the board are outside the outlines and are skipped.
// Each result is a plan group { type: 'fill', color, points, lines: [] }.
function bucketFillPlan(img, lines, view) {
  const w = BOARD_W, h = BOARD_H;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = EDGE_PEN;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const line of lines) {
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (line.length === 1) ctx.lineTo(line[0][0] + 0.5, line[0][1]);
    ctx.stroke();
  }
  const px = ctx.getImageData(0, 0, w, h).data;
  const wall = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (px[i * 4] < 200) wall[i] = 1;

  const label = new Int32Array(w * h).fill(-1);
  const stack = [];
  // Areas connected to the border of the board are outside: label 0.
  const outside = [];
  for (let x = 0; x < w; x++) outside.push(x, x + (h - 1) * w);
  for (let y = 0; y < h; y++) outside.push(y * w, w - 1 + y * w);
  for (const i of outside) if (!wall[i] && label[i] < 0) { label[i] = 0; stack.push(i); }
  const spread = (id) => {
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const next = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1];
      for (const j of next) if (j >= 0 && !wall[j] && label[j] < 0) { label[j] = id; stack.push(j); }
    }
  };
  spread(0);

  const regions = [];
  let id = 0;
  for (let i = 0; i < w * h; i++) {
    if (wall[i] || label[i] >= 0) continue;
    id++;
    label[i] = id;
    stack.push(i);
    spread(id);
    regions.push({ id, pixels: [] });
  }
  for (let i = 0; i < w * h; i++) if (label[i] > 0) regions[label[i] - 1].pixels.push(i);

  const [r, g, b] = toChannels(img, w, h, view);
  const fills = [];
  for (const region of regions) {
    if (region.pixels.length < FILL_MIN_AREA) continue;
    // A point well inside the area: the pixel farthest from its border.
    const inside = new Set(region.pixels);
    const dist = new Map();
    let frontier = [];
    for (const i of region.pixels) {
      const x = i % w;
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      if (near.some((j) => !inside.has(j))) { dist.set(i, 1); frontier.push(i); }
    }
    let best = region.pixels[0], bestD = 0, d = 1;
    while (frontier.length) {
      const next = [];
      for (const i of frontier) {
        if (dist.get(i) > bestD) { bestD = dist.get(i); best = i; }
        const x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (inside.has(j) && !dist.has(j)) { dist.set(j, d + 1); next.push(j); }
        }
      }
      frontier = next;
      d++;
    }
    if (bestD < 2) continue; // too thin to click safely inside
    let sr = 0, sg = 0, sb = 0;
    for (const i of region.pixels) { sr += r[i]; sg += g[i]; sb += b[i]; }
    const n = region.pixels.length;
    const col = [sr / n, sg / n, sb / n];
    if (col.every((v) => v > 238)) continue; // white: the board is white already
    const hex = '#' + col.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
    fills.push({ area: n, color: hex, point: [best % w, Math.floor(best / w)] });
  }
  fills.sort((a, b) => b.area - a.area);

  // One group per colour, so the colour is picked once for all its clicks.
  const byColour = new Map();
  for (const f of fills.slice(0, FILL_MAX)) {
    if (!byColour.has(f.color)) byColour.set(f.color, []);
    byColour.get(f.color).push(f.point);
  }
  return [...byColour].map(([color, points]) => ({ type: 'fill', color, points, lines: [] }));
}

// Seconds a plan takes to draw.
function planTime(plan) {
  return plan.reduce((t, g) => t + COLOUR_SWITCH_S + (g.type === 'fill'
    ? g.points.length * FILL_CLICK_S
    : g.lines.reduce((u, l) => u + length(l) / g.speed + (g.pause[0] + g.pause[1]) / 2000, 0)), 0);
}

// The mosaic: the smallest squares (most detail) that can be painted within
// MOSAIC_SECONDS. "detail" sets how many colours are used (5 to 20).
function imageToMosaic(img, detail, view = fitView(img)) {
  const w = BOARD_W, h = BOARD_H;
  const ch = toChannels(img, w, h, view);
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const box = {
    x0: Math.max(0, Math.round(view.x)), y0: Math.max(0, Math.round(view.y)),
    x1: Math.min(w, Math.round(view.x + iw * view.s)), y1: Math.min(h, Math.round(view.y + ih * view.s)),
  };
  if (box.x1 <= box.x0 || box.y1 <= box.y0) return [];
  const k = Math.round(5 + (detail / 100) * 15);
  let plan = [];
  for (const cell of [6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 32, 40]) {
    plan = mosaicAt(ch, w, box, cell, k);
    if (planTime(plan) <= MOSAIC_SECONDS) break;
  }
  return plan;
}

function mosaicAt([r, g, b], w, box, cell, k) {
  const cols = Math.ceil((box.x1 - box.x0) / cell), rows = Math.ceil((box.y1 - box.y0) / cell);
  // Average colour of every square.
  const avg = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      const ya = box.y0 + row * cell, xa = box.x0 + col * cell;
      for (let y = ya; y < Math.min(ya + cell, box.y1); y++)
        for (let x = xa; x < Math.min(xa + cell, box.x1); x++) {
          const i = y * w + x;
          sr += r[i]; sg += g[i]; sb += b[i]; n++;
        }
      avg.push([sr / n, sg / n, sb / n]);
    }
  const { centres, label } = kmeans(avg, k);
  const groups = centres.map((c) => ({ c, lines: [] }));
  const half = cell / 2;
  // Each run of same-colour squares in a row becomes one line through their
  // middles. The round pen is as wide as a square's diagonal (1.45 x side),
  // so it covers the corners too and no white shows between squares.
  for (let row = 0; row < rows; row++) {
    const y = Math.min(box.y0 + row * cell + half, box.y1 - 1);
    for (let col = 0; col < cols; ) {
      const lab = label[row * cols + col];
      let end = col;
      while (end + 1 < cols && label[row * cols + end + 1] === lab) end++;
      const xa = box.x0 + col * cell + half, xb = Math.min(box.x0 + end * cell + half, box.x1 - 1);
      groups[lab].lines.push(end === col ? [[xa, y]] : [[xa, y], [xb, y]]);
      col = end + 1;
    }
  }
  const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const light = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  return groups
    .filter((gr) => gr.lines.length && !gr.c.every((v) => v > 238)) // white: the board is white already
    .sort((a, b) => light(b.c) - light(a.c)) // lightest first, darker details on top
    .map((gr) => ({ color: hex(gr.c), size: Math.min(50, Math.ceil(cell * 1.45)), speed: MOSAIC_PX_PER_S, pause: MOSAIC_PAUSE_MS, lines: gr.lines }));
}

// k-means: groups colours into k clusters; starts from colours spread by brightness.
function kmeans(pts, k) {
  k = Math.min(k, pts.length);
  const byLight = pts.map((p, i) => [0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2], i]).sort((a, b) => a[0] - b[0]);
  let centres = [...Array(k).keys()].map((j) => pts[byLight[Math.floor(((j + 0.5) * pts.length) / k)][1]].slice());
  const label = new Int32Array(pts.length);
  for (let it = 0; it < 10; it++) {
    for (let i = 0; i < pts.length; i++) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < k; j++) {
        const d = (pts[i][0] - centres[j][0]) ** 2 + (pts[i][1] - centres[j][1]) ** 2 + (pts[i][2] - centres[j][2]) ** 2;
        if (d < bd) { bd = d; best = j; }
      }
      label[i] = best;
    }
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) { const s = sum[label[i]]; s[0] += pts[i][0]; s[1] += pts[i][1]; s[2] += pts[i][2]; s[3]++; }
    centres = centres.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  return { centres, label };
}

// Where the picture sits on the board: board x = view.x + view.s * picture x.
// By default the whole picture, centred, with a small margin.
function fitView(img) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const s = Math.min((BOARD_W * 0.92) / iw, (BOARD_H * 0.92) / ih);
  return { s, x: (BOARD_W - iw * s) / 2, y: (BOARD_H - ih * s) / 2 };
}

// detail: 1-100. Higher keeps weaker edges and shorter lines.
// view: where the picture sits on the board (see fitView); parts outside are cut off.
function imageToStrokes(img, detail, view = fitView(img)) {
  const w = BOARD_W;
  const h = BOARD_H;
  const [r, g, b] = bilateral(toChannels(img, w, h, view), w, h).map((c) => blur(c, w, h));
  // Edges are looked for in red, green and blue separately, keeping the
  // strongest at each pixel: two colours of the same brightness (a blue
  // window on a beige wall) still make an edge, which grey alone would miss.
  const { mag, dir } = strongest([sobel(r, w, h), sobel(g, w, h), sobel(b, w, h)]);
  maskPictureEdge(mag, w, h, img, view);
  const thin = suppress(mag, dir, w, h);
  const { high, low } = thresholds(mag, thin, w, h, detail, img, view);
  const edges = hysteresis(thin, w, h, high, low);
  const minLen = 6 + (100 - detail) / 5;
  const lines = [];
  for (const px of trace(edges, w, h)) {
    // Weak tails (a faint trail running off a real edge into a flat area) are cut off.
    let a = 0, z = px.length - 1;
    while (a <= z && thin[px[a][1] * w + px[a][0]] < high) a++;
    while (z >= a && thin[px[z][1] * w + px[z][0]] < high) z--;
    if (z - a < 2) continue;
    const pts = px.slice(a, z + 1);
    const strength = pts.reduce((t, [x, y]) => t + thin[y * w + x], 0) / pts.length / high;
    const line = simplify(pts, 0.7);
    const len = length(line);
    const closed = pts.length > 6 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 3;
    if (strength < 1) continue; // weak on average: noise or soft shading
    if (turning(line) / len > 0.3 && strength < 2) continue; // zigzag: noise
    if (len < minLen && !(closed && len >= 10 && strength >= 1.5)) continue; // too short, unless a small, clear closed shape
    lines.push({ line: smooth(line), worth: len * Math.min(strength, 3) * (closed ? 1.3 : 1) });
  }

  // The most important lines (long, clear, closed shapes) first, as long as
  // the drawing fits in the time budget (hand speed, a pause before each line).
  lines.sort((a, b) => b.worth - a.worth);
  let secs = 0;
  return orderStrokes(lines.map((l) => l.line).filter((l) => (secs += drawTime([l])) <= MAX_SECONDS));
}

// The two edge thresholds. Normally a share of the strongest edge, as in
// plain Canny; but a picture with very strong outlines would then lose its
// soft details, so the strong threshold is never set higher than a multiple of
// the picture's noise (the typical edge strength inside it). Higher detail
// lowers both.
function thresholds(mag, thin, w, h, detail, img, view) {
  let max = 0;
  for (let i = 0; i < thin.length; i++) if (thin[i] > max) max = thin[i];
  const vals = [];
  const x0 = Math.max(0, Math.ceil(view.x)), y0 = Math.max(0, Math.ceil(view.y));
  const x1 = Math.min(w, Math.floor(view.x + (img.naturalWidth || img.width) * view.s));
  const y1 = Math.min(h, Math.floor(view.y + (img.naturalHeight || img.height) * view.s));
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) vals.push(mag[y * w + x]);
  vals.sort((a, b) => a - b);
  const noise = Math.max(3, vals[Math.floor(vals.length / 2)] || 0);
  const byMax = max * 0.35 * (1 - detail / 100) ** 2;
  const byNoise = noise * (4 + (100 - detail) * 0.12);
  const high = Math.max(12, noise * 3, Math.min(byMax, byNoise));
  return { high, low: high * 0.6 };
}

// Total change of direction along a line, in radians.
function turning(pts) {
  let t = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a1 = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
    const a2 = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    t += d;
  }
  return t;
}

// Seconds the bot takes to draw these lines.
function drawTime(lines) {
  return lines.reduce((t, l) => t + length(l) / PEN_PX_PER_S + LINE_PAUSE_S, 0);
}

// Per pixel, the Sobel result of whichever colour channel changes most there.
function strongest(results) {
  const { mag, dir } = results[0];
  for (const o of results.slice(1))
    for (let i = 0; i < mag.length; i++) if (o.mag[i] > mag[i]) { mag[i] = o.mag[i]; dir[i] = o.dir[i]; }
  return { mag, dir };
}

// The picture placed on the board as `view` says, on white (so transparent
// PNGs work), as its red, green and blue channels (0-255).
function toChannels(img, w, h, view) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  ctx.drawImage(img, view.x, view.y, iw * view.s, ih * view.s);
  const d = ctx.getImageData(0, 0, w, h).data;
  const ch = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) ch[c][i] = d[i * 4 + c];
  return ch;
}

// The picture's own border against the white around it is not part of the
// drawing: no edges within a few pixels of it.
function maskPictureEdge(mag, w, h, img, view) {
  const x0 = view.x, y0 = view.y;
  const x1 = x0 + (img.naturalWidth || img.width) * view.s;
  const y1 = y0 + (img.naturalHeight || img.height) * view.s;
  const near = (v, e) => Math.abs(v - e) < 4;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (near(x, x0) || near(x, x1) || near(y, y0) || near(y, y1)) mag[y * w + x] = 0;
}

// Bilateral filter: each pixel becomes the average of its neighbours, weighted
// by how close they are AND how similar in colour. Noise inside a flat area
// (JPEG blocks, grain) is smoothed away, while a real edge, where the colour
// jumps, stays sharp.
function bilateral([r, g, b], w, h) {
  const R = 3; // 7x7 neighbourhood
  const SIGMA_C = 28; // colour difference that counts as "similar"
  const space = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) space.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * 2 * 2))]);
  const colour = new Float32Array(3 * 256 * 256 + 1);
  for (let i = 0; i < colour.length; i++) colour[i] = Math.exp(-i / (2 * SIGMA_C * SIGMA_C));
  const out = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let sw = 0, sr = 0, sg = 0, sb = 0;
      for (const [dx, dy, ws] of space) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        const d1 = r[j] - r[i], d2 = g[j] - g[i], d3 = b[j] - b[i];
        const wt = ws * colour[(d1 * d1 + d2 * d2 + d3 * d3) | 0];
        sw += wt; sr += wt * r[j]; sg += wt * g[j]; sb += wt * b[j];
      }
      out[0][i] = sr / sw; out[1][i] = sg / sw; out[2][i] = sb / sw;
    }
  return out;
}

// One round of Chaikin's corner cutting: corners become small curves, so
// lines look drawn by hand rather than made of straight pieces.
function smooth(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
  }
  out.push(pts[pts.length - 1]);
  return out.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

// 5x5 Gaussian blur, as two 1-D passes with the kernel [1 4 6 4 1] / 16.
function blur(src, w, h) {
  const k = [1, 4, 6, 4, 1];
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const clamp = (v, max) => (v < 0 ? 0 : v > max ? max : v);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -2; i <= 2; i++) s += k[i + 2] * src[y * w + clamp(x + i, w - 1)];
      tmp[y * w + x] = s / 16;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -2; i <= 2; i++) s += k[i + 2] * tmp[clamp(y + i, h - 1) * w + x];
      out[y * w + x] = s / 16;
    }
  return out;
}

// Sobel gradients: strength and direction (rounded to 0, 45, 90 or 135 degrees).
function sobel(src, w, h) {
  const mag = new Float32Array(w * h);
  const dir = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = (dx, dy) => src[(y + dy) * w + x + dx];
      const gx = -p(-1, -1) - 2 * p(-1, 0) - p(-1, 1) + p(1, -1) + 2 * p(1, 0) + p(1, 1);
      const gy = -p(-1, -1) - 2 * p(0, -1) - p(1, -1) + p(-1, 1) + 2 * p(0, 1) + p(1, 1);
      const i = y * w + x;
      mag[i] = Math.hypot(gx, gy);
      let a = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (a < 0) a += 180;
      dir[i] = a < 22.5 || a >= 157.5 ? 0 : a < 67.5 ? 1 : a < 112.5 ? 2 : 3;
    }
  return { mag, dir };
}

// Keeps a pixel only where it is the strongest across the edge, so edges are 1 pixel wide.
function suppress(mag, dir, w, h) {
  const out = new Float32Array(w * h);
  const step = [[1, 0], [1, 1], [0, 1], [-1, 1]];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (!m) continue;
      const [dx, dy] = step[dir[i]];
      if (m >= mag[i + dy * w + dx] && m >= mag[i - dy * w - dx]) out[i] = m;
    }
  return out;
}

// Strong edges (>= high) are kept; weak ones (>= low) only when connected to a strong one.
function hysteresis(m, w, h, high, low) {
  const out = new Uint8Array(w * h);
  const stack = [];
  for (let i = 0; i < m.length; i++) if (m[i] >= high) { out[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!out[j] && m[j] >= low) { out[j] = 1; stack.push(j); }
      }
  }
  return out;
}

// Follows connected edge pixels into lines: open lines from their ends first, then closed loops.
const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
function trace(edges, w, h) {
  const left = edges.slice();
  const count = (x, y) => {
    let n = 0;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && left[ny * w + nx]) n++;
    }
    return n;
  };
  // At each step, goes on in the direction closest to the last one, so
  // diagonal edges come out straight instead of as steps.
  const walk = (x, y) => {
    const line = [[x, y]];
    left[y * w + x] = 0;
    let pdx = 0, pdy = 0;
    for (;;) {
      let next = null, best = -Infinity;
      for (const [dx, dy] of NEIGHBORS) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !left[ny * w + nx]) continue;
        const score = (dx * pdx + dy * pdy) / Math.hypot(dx, dy) - (dx && dy ? 0.01 : 0);
        if (score > best) { best = score; next = [nx, ny, dx, dy]; }
      }
      if (!next) return line;
      [x, y, pdx, pdy] = next;
      left[y * w + x] = 0;
      line.push([x, y]);
    }
  };
  const lines = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (left[y * w + x] && count(x, y) <= 1) lines.push(walk(x, y));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (left[y * w + x]) lines.push(walk(x, y));
  return lines;
}

// Ramer-Douglas-Peucker: drops points that lie within eps of the straight line between kept ones.
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1, dist = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > dist) { dist = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function length(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

// Draws the lines in a sensible order: each next line starts near where the
// last one ended (and runs in whichever direction starts closer).
function orderStrokes(strokes) {
  const out = [];
  let at = [0, 0];
  const left = strokes.slice();
  while (left.length) {
    let best = 0, bestD = Infinity, flip = false;
    left.forEach((s, i) => {
      const d0 = Math.hypot(s[0][0] - at[0], s[0][1] - at[1]);
      const d1 = Math.hypot(s[s.length - 1][0] - at[0], s[s.length - 1][1] - at[1]);
      if (d0 < bestD) { bestD = d0; best = i; flip = false; }
      if (d1 < bestD) { bestD = d1; best = i; flip = true; }
    });
    const s = left.splice(best, 1)[0];
    if (flip) s.reverse();
    out.push(s);
    at = s[s.length - 1];
  }
  return out;
}
