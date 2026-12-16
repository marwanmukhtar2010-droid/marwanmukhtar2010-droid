import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const HALF = 630;
const FULL = 1280;
const MONO = 0.6;

// ---------- palette (references/design-tokens.md) ----------
const THEMES = {
  light: {
    key: 'light',
    bg: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    muted: '#7A5E5A',
    panel: '#F7ECE5',
    glint: '#F08A80',
    shades: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    portrait: ['#F1E2DD', '#F7C6BF', '#F3A79F', '#F08A80', '#E1141A', '#B70E14', '#9A0B10'],
  },
  dark: {
    key: 'dark',
    bg: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    muted: '#A98F8B',
    panel: '#1C0F10',
    glint: '#FF5A5E',
    shades: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    portrait: ['#24100F', '#5A0D12', '#7A1015', '#9A1218', '#C41419', '#E1141A', '#FF5A5E'],
  },
};

// ---------- helpers ----------
const r2 = (v) => Math.round(v * 100) / 100;
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const textW = (s, size) => String(s).length * size * MONO;

function cut(s, maxW, size) {
  s = String(s);
  if (textW(s, size) <= maxW) return s;
  let out = s;
  while (out.length > 1 && textW(out + '…', size) > maxW) out = out.slice(0, -1);
  return out + '…';
}

function wrap(s, size, maxW, maxLines) {
  const words = String(s).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textW(next, size) <= maxW || !line) {
      line = textW(next, size) <= maxW ? next : cut(word, maxW, size);
    } else {
      lines.push(line);
      line = word;
    }
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.length > 0) {
    const used = lines.join(' ').split(/\s+/).length;
    if (used < words.length) lines[maxLines - 1] = cut(lines[maxLines - 1], maxW, size);
  }
  return lines.slice(0, maxLines);
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const hash7 = (s) => fnv1a(String(s)).toString(16).padStart(8, '0').slice(0, 7);

function rng(seedStr) {
  let s = fnv1a(seedStr) || 0x9e3779b9;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const delays = (ms) => (Array.isArray(ms) ? ms.map((v) => `${v}ms`).join(',') : `${ms}ms`);

function sq(x, y, size, fill, { rx = 2, h = null, stroke = null, sw = 1, cls = null, delay = null } = {}) {
  const attrs = [
    `x="${r2(x)}"`, `y="${r2(y)}"`, `width="${r2(size)}"`, `height="${r2(h ?? size)}"`, `rx="${r2(rx)}"`,
  ];
  if (fill !== null && fill !== undefined) attrs.push(`fill="${fill}"`);
  if (stroke) attrs.push(`stroke="${stroke}"`, `stroke-width="${sw}"`);
  if (cls) attrs.push(`class="${cls}"`);
  if (delay !== null && delay !== undefined) attrs.push(`style="animation-delay:${delays(delay)}"`);
  return `<rect ${attrs.join(' ')}/>`;
}

function txt(x, y, str, { size = 13, fill, anchor = null, weight = null, cls = null, delay = null, letterSpacing = null } = {}) {
  const attrs = [`x="${r2(x)}"`, `y="${r2(y)}"`, `font-size="${size}"`];
  if (fill) attrs.push(`fill="${fill}"`);
  if (anchor) attrs.push(`text-anchor="${anchor}"`);
  if (weight) attrs.push(`font-weight="${weight}"`);
  if (letterSpacing !== null) attrs.push(`letter-spacing="${letterSpacing}"`);
  if (cls) attrs.push(`class="${cls}"`);
  if (delay !== null && delay !== undefined) attrs.push(`style="animation-delay:${delays(delay)}"`);
  return `<text ${attrs.join(' ')}>${esc(str)}</text>`;
}

const grp = (cls, delay, inner, extra = '') =>
  `<g class="${cls}"${delay !== null && delay !== undefined ? ` style="animation-delay:${delays(delay)}"` : ''}${extra}>${inner}</g>`;

// ---------- embedded subset font ----------
let fontBuffer = null;
const fontCache = new Map();
async function fontFace(text) {
  const chars = [...new Set(text)].sort().join('');
  if (fontCache.has(chars)) return fontCache.get(chars);
  if (!fontBuffer) fontBuffer = await readFile(path.join(HERE, 'fonts', 'JetBrainsMono-Regular.ttf'));
  const buf = await subsetFont(fontBuffer, chars, { targetFormat: 'woff2' });
  const face = `@font-face{font-family:JBM;src:url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2');font-style:normal;font-weight:400}`;
  fontCache.set(chars, face);
  return face;
}

// ---------- motion (references/motion-system.md) ----------
const KEYFRAMES = `
@keyframes pop{0%{opacity:0;transform:scale(.2);animation-timing-function:cubic-bezier(.16,1,.3,1)}7%{opacity:1;transform:scale(1.12);animation-timing-function:cubic-bezier(.175,.885,.32,1.275)}13%{opacity:1;transform:scale(1)}88%{opacity:1;transform:scale(1);animation-timing-function:cubic-bezier(.4,0,1,1)}94%{opacity:0;transform:scale(.62)}100%{opacity:0;transform:scale(.2)}}
@keyframes drop{0%{opacity:0;transform:translateY(-26px);animation-timing-function:cubic-bezier(.16,1,.3,1)}8%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0);animation-timing-function:cubic-bezier(.4,0,1,1)}95%,100%{opacity:0;transform:translateY(-26px)}}
@keyframes flip{0%{opacity:0;transform:scaleX(.04);animation-timing-function:cubic-bezier(.16,1,.3,1)}7%{opacity:1;transform:scaleX(1)}88%{opacity:1;transform:scaleX(1);animation-timing-function:cubic-bezier(.4,0,1,1)}95%,100%{opacity:0;transform:scaleX(.04)}}
@keyframes fade{0%{opacity:0;animation-timing-function:cubic-bezier(.2,0,0,1)}8%{opacity:1}88%{opacity:1;animation-timing-function:cubic-bezier(.4,0,1,1)}94%,100%{opacity:0}}
@keyframes row{0%{opacity:0;transform:translateY(14px);animation-timing-function:cubic-bezier(.16,1,.3,1)}8%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0);animation-timing-function:cubic-bezier(.4,0,1,1)}95%,100%{opacity:0;transform:translateY(14px)}}
`;

const ANIM_CLASSES = ['pop', 'drop', 'flip', 'fade', 'row'];
const REDUCED_LIST = '.pop,.drop,.flip,.fade,.row,.glint,.name,.noise,.sweep,.bar,.note,.line';

function baseCss() {
  return `text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}
.pop,.drop,.flip,.fade,.row,.name{transform-box:fill-box;transform-origin:center}
@media (prefers-reduced-motion:reduce){${REDUCED_LIST}{animation:none!important}}`;
}

function animCss(dur) {
  return KEYFRAMES + ANIM_CLASSES.map((c) => `.${c}{animation:${c} ${dur}s linear infinite}`).join('\n');
}

// ---------- card shell ----------
async function card({ name, w, h, theme, body, css, label }) {
  const text = body.replace(/<[^>]*>/g, '');
  const face = await fontFace(text);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">`,
    `<style>${face}\n${baseCss()}\n${css}</style>`,
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="18" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1"/>`,
    body,
    '</svg>',
    '',
  ].join('\n');
}

// ---------- icons ----------
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const ICONS = {};
for (const [key, val] of Object.entries(simpleIcons)) {
  if (key.startsWith('si') && val && typeof val.path === 'string') {
    ICONS[slug(val.title ?? key)] = val.path;
    if (val.slug) ICONS[slug(val.slug)] = val.path;
  }
}

const LINE_ICONS = {
  mail: '<path d="M3.5 6.5h17v11h-17V6.5zM3.5 6.8l8.5 6 8.5-6"/>',
  reactnative: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M10.5 18.5h3"/>',
  codex: '<path d="M4.4 7.2 9.2 12l-4.8 4.8M12.6 17h7"/>',
};

function icon(name, x, y, size, color) {
  const k = slug(name);
  const scale = size / 24;
  if (LINE_ICONS[k]) {
    return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(scale)})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LINE_ICONS[k]}</g>`;
  }
  if (ICONS[k]) {
    return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(scale)})"><path d="${ICONS[k]}" fill="${color}"/></g>`;
  }
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(scale)})"><rect x="3" y="3" width="18" height="18" rx="4.5" fill="none" stroke="${color}" stroke-width="1.8"/><rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="${color}"/></g>`;
}

// ---------- photo -> square grid (references/portrait-grid.md) ----------
async function portraitLevels(file, cols = 40) {
  const meta = await sharp(file).metadata();
  const rows = Math.max(1, Math.round((cols * meta.height) / meta.width));
  const { data } = await sharp(file)
    .resize(cols, rows, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const lums = [];
  for (let i = 0; i < cols * rows; i++) {
    lums.push(0.2126 * data[i * 3] + 0.7152 * data[i * 3 + 1] + 0.0722 * data[i * 3 + 2]);
  }
  const sorted = [...lums].sort((a, b) => a - b);
  let lo = sorted[Math.floor(0.01 * (sorted.length - 1))];
  let hi = sorted[Math.floor(0.99 * (sorted.length - 1))];
  if (hi <= lo) hi = lo + 1;
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const lum = lums[r * cols + c];
      row.push(Math.min(1, Math.max(0, (lum - lo) / (hi - lo))));
    }
    grid.push(row);
  }
  return { grid, rows, cols };
}

// ---------- 5x7 pixel font ----------
const PIXEL = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '01010', '00100', '00100', '00100', '01010', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['01110', '10001', '00001', '00110', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  ':': ['00000', '00110', '00110', '00000', '00110', '00110', '00000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '>': ['10000', '01000', '00100', '00010', '00100', '01000', '10000'],
  '<': ['00001', '00010', '00100', '01000', '00100', '00010', '00001'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  '+': ['00000', '00100', '00100', '01110', '00100', '00100', '00000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
};
const pixelGlyph = (ch) => PIXEL[ch] ?? PIXEL['?'];

// ---------- shared bits ----------
function sampleBadge(theme, x, y) {
  const w = textW('Sample data', 10) + 18;
  return (
    sq(x - w, y - 13, w, theme.panel, { rx: 6, h: 20, stroke: theme.border, sw: 1 }) +
    txt(x - w / 2, y + 1, 'Sample data', { size: 10, fill: theme.muted, anchor: 'middle' })
  );
}

function computeStreaks(days) {
  let longest = { days: 0, start: null, end: null };
  let runDays = 0;
  let runStart = null;
  for (const d of days) {
    if (d.count > 0) {
      if (runDays === 0) runStart = d.date;
      runDays += 1;
      if (runDays > longest.days) longest = { days: runDays, start: runStart, end: d.date };
    } else {
      runDays = 0;
      runStart = null;
    }
  }
  let current = { days: 0, start: null, end: null };
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i -= 1;
  let count = 0;
  let end = null;
  let start = null;
  while (i >= 0 && days[i].count > 0) {
    if (end === null) end = days[i].date;
    start = days[i].date;
    count += 1;
    i -= 1;
  }
  if (count > 0) current = { days: count, start, end };
  return { current, longest };
}

// ---------- data (references/data-contract.md) ----------
function sampleData(cfg) {
  const rand = rng('sample:' + cfg.username);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const days = [];
  for (let i = 370; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
    const dow = d.getUTCDay();
    const weekend = dow === 0 || dow === 6;
    let count;
    if (weekend) count = rand() < 0.62 ? 0 : 1 + Math.floor(rand() * 3);
    else count = rand() < 0.3 ? 0 : 1 + Math.floor(rand() * 7);
    days.push({ date: d.toISOString().slice(0, 10), count, dow });
  }
  const runStart = days.length - 47;
  for (let k = 0; k < 27; k++) days[runStart + k].count = 2 + (k % 4);
  for (let k = 0; k < 6; k++) days[days.length - 6 + k].count = 1 + (k % 3);

  const weeks = [];
  let week = [];
  for (const d of days) {
    week.push({ date: d.date, count: d.count });
    if (d.dow === 6) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length) weeks.push(week);

  return {
    fetchedAt: new Date().toISOString(),
    login: cfg.username,
    followers: 4,
    repoCount: 10,
    stars: 17,
    commits: 486,
    pullRequests: 38,
    issues: 21,
    totalContributions: 612,
    languages: [
      { name: 'TypeScript', size: 412000 },
      { name: 'CSS', size: 96000 },
      { name: 'JavaScript', size: 74000 },
      { name: 'HTML', size: 38000 },
      { name: 'Python', size: 12000 },
      { name: 'Shell', size: 4000 },
    ],
    repos: cfg.projects.map((p) => ({ name: p.name, stars: 0, language: p.language ?? null })),
    calendar: { weeks },
    streaks: computeStreaks(days),
    sample: true,
  };
}

async function loadData(cfg) {
  const file = path.join(HERE, 'data', 'github.json');
  try {
    await access(file);
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (!data.calendar?.weeks?.length) throw new Error('calendar missing');
    for (const project of cfg.projects) {
      const repo = (data.repos || []).find(
        (r) => r.name.toLowerCase() === project.name.toLowerCase(),
      );
      if (repo?.language) project.language = repo.language;
    }
    return { ...data, sample: false };
  } catch {
    console.log('No usable profile/data/github.json — using sample data.');
    return sampleData(cfg);
  }
}

// ---------- card builders (references/card-specs.md) ----------
async function headerCard(theme, cfg) {
  const D = 12;
  const W = FULL;
  const H = 420;
  const cell = 7.8;
  const pad = 1.4;
  const px = 40;
  const py = 15;

  let grid;
  let pcols = 40;
  let prows = 40;
  try {
    const res = await portraitLevels(path.join(ROOT, cfg.photo), 40);
    grid = res.grid;
    pcols = res.cols;
    prows = res.rows;
  } catch {
    grid = Array.from({ length: 40 }, () => Array(40).fill(0));
    prows = 40;
  }

  let body = `<rect x="${px - 8}" y="${py - 8}" width="${r2(pcols * cell + 16)}" height="${r2(prows * cell + 16)}" rx="12" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1.5"/>`;
  for (let c = 0; c < pcols; c++) {
    let col = '';
    for (let r = 0; r < prows; r++) {
      const norm = grid[r][c];
      const level =
        theme.key === 'dark'
          ? Math.min(6, Math.round(Math.pow(norm, 0.85) * 6))
          : Math.min(6, Math.round((1 - norm) * 6));
      col += sq(px + c * cell + pad / 2, py + r * cell + pad / 2, cell - pad, theme.portrait[level], { rx: 1.7 });
    }
    body += grp('pop', c * 20, col);
  }

  // pixel name + contribution noise
  const nameStr = String(cfg.name).slice(0, 8).toUpperCase();
  const nameCols = nameStr.length * 6 - 1;
  const avail = W - 440 - 40;
  const ncell = Math.min(18, Math.floor(avail / Math.max(1, nameCols)));
  const nx = 440;
  const ny = 100;
  const nsize = ncell - 2.2;
  const rand = rng('graph:' + cfg.username);
  for (let c = 0; c < nameCols; c++) {
    let noise = '';
    for (let r = 0; r < 7; r++) {
      const shade = Math.floor(rand() * 5);
      noise += sq(nx + c * ncell, ny + r * ncell, nsize, theme.shades[shade], { rx: 2.2 });
    }
    body += `<g class="noise" opacity="0" style="animation-delay:${c * 14}ms">${noise}</g>`;
  }
  for (let c = 0; c < nameCols; c++) {
    if (c % 6 === 5) continue;
    const glyph = pixelGlyph(nameStr[Math.floor(c / 6)]);
    const gc = c % 6;
    let letters = '';
    for (let r = 0; r < 7; r++) {
      if (glyph[r][gc] === '1') letters += sq(nx + c * ncell, ny + r * ncell, nsize, null, { rx: 2.2 });
    }
    body += `<g class="name" fill="${theme.shades[4]}" style="animation-delay:${700 + c * 26}ms,${2500 + c * 26}ms">${letters}</g>`;
  }

  body += txt(440, 288, cut(cfg.role, 780, 22), { size: 22, fill: theme.text, cls: 'fade', delay: 1500 });
  body += txt(440, 322, cfg.location, { size: 17, fill: theme.muted, cls: 'fade', delay: 1650 });

  const css =
    animCss(D) +
    `\n.name{animation:pop ${D}s linear infinite,glint ${D}s linear infinite}` +
    `\n.noise{animation:noise ${D}s linear infinite}` +
    `\n@keyframes glint{0%,24%{fill:${theme.shades[4]}}29%{fill:${theme.glint}}34%,100%{fill:${theme.shades[4]}}}` +
    `\n@keyframes noise{0%{opacity:0}4%{opacity:.95}24%{opacity:.95}32%,100%{opacity:0}}`;

  return { name: 'header', w: W, h: H, theme, body, css, label: `${cfg.name} — ${cfg.role}, ${cfg.location}` };
}

function aboutCard(theme, cfg) {
  const D = 11;
  const W = FULL;
  const H = 320;
  const rows = cfg.about.slice(0, 5);
  const top = 100;
  const step = 56;
  const lineX = 52;
  const firstY = top - 6;
  const lastY = top + (rows.length - 1) * step - 6;
  const len = Math.max(0, lastY - firstY);

  let body = txt(40, 52, 'git log --graph --oneline', { size: 15, fill: theme.muted });
  body += `<line x1="40" y1="70" x2="${W - 40}" y2="70" stroke="${theme.border}" stroke-width="1"/>`;
  body += `<line class="line" x1="${lineX}" y1="${firstY}" x2="${lineX}" y2="${lastY}" stroke="${theme.shades[1]}" stroke-width="2" stroke-linecap="round"/>`;

  rows.forEach((commit, i) => {
    const y = top + i * step;
    let inner = sq(lineX - 4.5, y - 6 - 4.5, 9, theme.shades[4], { rx: 2 });
    inner += txt(76, y, hash7(commit.message), { size: 15, fill: theme.shades[4] });
    if (i === 0) inner += txt(160, y, '(HEAD -> main)', { size: 14, fill: theme.muted });
    inner += txt(310, y, cut(commit.message, 780, 17), { size: 17, fill: theme.text });
    inner += txt(W - 40, y, commit.date, { size: 14, fill: theme.muted, anchor: 'end' });
    body += grp('row', 320 + i * 140, inner);
  });

  const css =
    animCss(D) +
    `\n.line{stroke-dasharray:${len};stroke-dashoffset:0;animation:draw ${D}s linear infinite}` +
    `\n@keyframes draw{0%{stroke-dashoffset:${len};animation-timing-function:cubic-bezier(.16,1,.3,1)}14%{stroke-dashoffset:0}88%{stroke-dashoffset:0;animation-timing-function:cubic-bezier(.4,0,1,1)}94%,100%{stroke-dashoffset:${len}}}`;

  return { name: 'about', w: W, h: H, theme, body, css, label: 'About — recent work as a git log graph' };
}

function stackCard(theme, cfg) {
  const D = 12;
  const pad = 36;
  const gap = 12;
  const cols = 8;
  const tileW = (FULL - pad * 2 - gap * (cols - 1) - 24) / cols;
  const tileH = 112;
  const items = cfg.stack.slice(0, 16);
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const H = pad * 2 + rows * tileH + (rows - 1) * gap;

  let body = '';
  items.forEach((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (tileW + gap);
    const y = pad + row * (tileH + gap);
    let inner = sq(x, y, tileW, theme.panel, { rx: 14, h: tileH, stroke: theme.border, sw: 1 });
    inner += icon(item, x + (tileW - 26) / 2, y + 24, 26, theme.text);
    inner += txt(x + tileW / 2, y + 86, cut(item, tileW - 16, 13), { size: 13, fill: theme.muted, anchor: 'middle' });
    body += grp('flip', 120 + i * 70, inner);
  });

  return { name: 'stack', w: FULL, h: H, theme, body, css: animCss(D), label: `Stack — ${items.length} tools` };
}

function statsCard(theme, cfg, data) {
  const D = 11;
  const W = HALF;
  const H = 320;
  const items = [
    { label: 'commits', value: data.commits },
    { label: 'PRs', value: data.pullRequests },
    { label: 'issues', value: data.issues },
    { label: 'stars', value: data.stars },
    { label: 'repos', value: data.repoCount },
  ];
  const max = Math.max(...items.map((i) => i.value));
  const blocks = (v) =>
    max <= 0 ? 1 : Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(max + 1)) * 9));

  let body = txt(28, 40, 'GitHub stats · last 12 months', { size: 13, fill: theme.muted });
  if (data.sample) body += sampleBadge(theme, W - 28, 40);

  const colW = (W - 56) / 5;
  const bottom = 268;
  const pitch = 17;
  items.forEach((item, i) => {
    const cx = 28 + i * colW + colW / 2;
    const n = blocks(item.value);
    for (let b = 0; b < n; b++) {
      body += sq(cx - 23, bottom - (b + 1) * pitch, 46, theme.shades[4], {
        rx: 3, h: 13, cls: 'drop', delay: 200 + i * 80 + b * 45,
      });
    }
    const delay = 200 + i * 80 + n * 45 + 120;
    body += txt(cx, bottom - n * pitch - 12, String(item.value), {
      size: 24, fill: theme.text, weight: 700, anchor: 'middle', cls: 'fade', delay,
    });
    body += txt(cx, bottom + 26, item.label, {
      size: 12, fill: theme.muted, anchor: 'middle', cls: 'fade', delay,
    });
  });

  return {
    name: 'stats', w: W, h: H, theme, body, css: animCss(D),
    label: `Stats — ${items.map((i) => `${i.value} ${i.label}`).join(', ')}`,
  };
}

function languagesCard(theme, cfg, data) {
  const D = 11;
  const W = HALF;
  const H = 320;
  const ranked = [...data.languages].sort((a, b) => b.size - a.size);
  const total = ranked.reduce((s, l) => s + l.size, 0) || 1;
  const withPct = ranked.map((l) => ({ name: l.name, pct: (l.size / total) * 100 }));
  const legend = withPct.slice(0, 4).map((l, i) => ({ ...l, color: theme.shades[i + 1] }));
  const restPct = withPct.slice(4).reduce((s, l) => s + l.pct, 0);
  if (restPct > 0.5) legend.push({ name: 'other', pct: restPct, color: theme.muted });

  const cumulative = [];
  let acc = 0;
  for (const entry of legend) {
    acc += entry.pct;
    cumulative.push(Math.round(acc));
  }
  const colorForCell = (i) => {
    for (let k = 0; k < legend.length; k++) if (cumulative[k] > i) return legend[k].color;
    return legend[legend.length - 1]?.color ?? theme.shades[1];
  };

  let body = txt(28, 38, 'Languages · by code size', { size: 13, fill: theme.muted });
  if (data.sample) body += sampleBadge(theme, W - 28, 38);

  const x0 = 28;
  const y0 = 64;
  const pitch = 24;
  const size = 19.5;
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    body += sq(x0 + c * pitch + (pitch - size) / 2, y0 + r * pitch + (pitch - size) / 2, size, colorForCell(i), {
      rx: 3, cls: 'pop', delay: 260 + i * 12,
    });
  }

  legend.forEach((entry, i) => {
    const y = 80 + i * 27;
    body += sq(300, y - 11, 12, entry.color, { rx: 2.5 });
    body += txt(320, y, cut(entry.name, 190, 13), { size: 13, fill: theme.text });
    body += txt(W - 28, y, `${entry.pct.toFixed(1)}%`, { size: 12, fill: theme.muted, anchor: 'end' });
  });

  return {
    name: 'languages', w: W, h: H, theme, body, css: animCss(D),
    label: `Languages — ${legend.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ')}`,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function streakCard(theme, cfg, data) {
  const D = 14;
  const W = FULL;
  const H = 300;
  const x0 = 64;
  const y0 = 96;
  const pitch = 16;
  const size = 13.5;
  const weeks = data.calendar.weeks;
  const flat = weeks.flat();
  const max = Math.max(0, ...flat.map((d) => d.count));
  const level = (c) => (c === 0 || max === 0 ? 0 : Math.min(4, 1 + Math.floor((c / max) * 3.999)));

  let body = txt(44, 40, 'Contributions · last 12 months', { size: 13, fill: theme.muted });
  if (data.sample) body += sampleBadge(theme, W - 44, 40);

  let prevMonth = null;
  const longest = data.streaks?.longest ?? { days: 0, start: null, end: null };
  let streakIdx = 0;

  weeks.forEach((week, wi) => {
    const first = week[0];
    if (first) {
      const m = new Date(first.date + 'T00:00:00Z').getUTCMonth();
      if (m !== prevMonth) {
        body += txt(x0 + wi * pitch, 84, MONTHS[m], { size: 10.5, fill: theme.muted });
        prevMonth = m;
      }
    }
    let inner = '';
    week.forEach((day, ri) => {
      const x = x0 + wi * pitch;
      const y = y0 + ri * pitch;
      const inLongest =
        longest.start && longest.end && day.date >= longest.start && day.date <= longest.end;
      if (inLongest) {
        inner += sq(x, y, size, theme.shades[Math.max(level(day.count), 2)], {
          rx: 2.5, cls: 'glint', delay: 1800 + streakIdx * 40,
        });
        streakIdx += 1;
      } else {
        inner += sq(x, y, size, theme.shades[level(day.count)], { rx: 2.5 });
      }
    });
    body += grp('pop', wi * 18, inner);
  });

  ['Mon', 'Wed', 'Fri'].forEach((label, i) => {
    const row = 1 + i * 2;
    body += txt(x0 - 10, y0 + row * pitch + size / 2 - 2, label, { size: 10.5, fill: theme.muted, anchor: 'end' });
  });

  let legendInner = txt(x0, 247, 'less', { size: 10.5, fill: theme.muted });
  for (let i = 0; i < 5; i++) {
    legendInner += sq(x0 + 34 + i * pitch, 236, size, theme.shades[i], { rx: 2.5 });
  }
  legendInner += txt(x0 + 34 + 5 * pitch + 8, 247, 'more', { size: 10.5, fill: theme.muted });
  body += grp('fade', 1100, legendInner);

  const dayWord = (n) => `${n} day${n === 1 ? '' : 's'}`;
  const range = (s) => (s.days > 0 && s.start ? `${s.start} → ${s.end}` : null);
  const cur = data.streaks?.current ?? { days: 0, start: null, end: null };
  const statRows = [
    { label: 'TOTAL CONTRIBUTIONS', value: String(data.totalContributions), sub: 'in the last year' },
    { label: 'CURRENT STREAK', value: dayWord(cur.days), sub: range(cur) ?? 'no active streak' },
    { label: 'LONGEST STREAK', value: dayWord(longest.days), sub: range(longest) ?? 'no streak yet' },
  ];
  statRows.forEach((row, i) => {
    const y = 84 + i * 72;
    const base = 900 + i * 180;
    body += txt(980, y, row.label, { size: 10.5, fill: theme.muted, letterSpacing: 0.6, cls: 'fade', delay: base });
    body += txt(980, y + 32, row.value, { size: 27, fill: theme.shades[4], weight: 700, cls: 'fade', delay: base + 60 });
    body += txt(980, y + 54, row.sub, { size: 10.5, fill: theme.muted, cls: 'fade', delay: base + 120 });
  });

  const css =
    animCss(D) +
    `\n.glint{animation:glow ${D}s linear infinite}` +
    `\n@keyframes glow{0%,20%{stroke:transparent;stroke-width:0;animation-timing-function:cubic-bezier(.2,0,0,1)}27%{stroke:${theme.shades[4]};stroke-width:2.4}35%,100%{stroke:transparent;stroke-width:0}}`;

  return {
    name: 'streak', w: W, h: H, theme, body, css,
    label: `Contributions — ${data.totalContributions} total, current streak ${cur.days} days, longest ${longest.days} days`,
  };
}

function projectsHeadingCard(theme, cfg) {
  const D = 10;
  const body =
    txt(40, 74, 'Projects', { size: 26, fill: theme.text, weight: 700, cls: 'fade' }) +
    txt(FULL - 40, 72, `${cfg.projects.length} repositories`, { size: 13, fill: theme.muted, anchor: 'end', cls: 'fade', delay: 200 });
  return { name: 'projects', w: FULL, h: 120, theme, body, css: animCss(D), label: `Projects — ${cfg.projects.length} repositories` };
}

function projectCard(theme, project, index) {
  const D = 10;
  const W = HALF;
  const H = 200;
  let body = txt(28, 48, cut(project.name, W - 56, 19), {
    size: 19, fill: theme.shades[4], weight: 700, cls: 'fade', delay: 60,
  });
  wrap(project.description, 13.5, W - 56, 2).forEach((line, i) => {
    body += txt(28, 80 + i * 21, line, { size: 13.5, fill: theme.muted, cls: 'fade', delay: 140 + i * 60 });
  });
  let langInner = sq(28, 130, 9, theme.shades[4], { rx: 2 });
  langInner += txt(44, 138, project.language ?? '', { size: 12.5, fill: theme.muted });
  body += grp('fade', 320, langInner);

  let x = 28;
  project.tags.slice(0, 3).forEach((tag, i) => {
    const labelText = cut(tag, 120, 10.5);
    const w = textW(labelText, 10.5) + 18;
    let inner = sq(x, 156, w, theme.panel, { rx: 6, h: 22, stroke: theme.border, sw: 1 });
    inner += txt(x + w / 2, 171, labelText, { size: 10.5, fill: theme.muted, anchor: 'middle' });
    body += grp('fade', 380 + i * 60, inner);
    x += w + 8;
  });

  return {
    name: `project-${index + 1}`, w: W, h: H, theme, body, css: animCss(D),
    label: `${project.name} — ${project.description}`,
  };
}

const LINK_META = {
  instagram: { label: 'Instagram', icon: 'Instagram' },
  github: { label: 'GitHub', icon: 'GitHub' },
  linkedin: { label: 'LinkedIn', icon: 'LinkedIn' },
  email: { label: 'Email', icon: 'Mail' },
};

function linkCard(theme, key, url) {
  const D = 10;
  const meta = LINK_META[slug(key)] ?? { label: key, icon: key };
  let inner = sq(16, 16, 268, theme.panel, { rx: 14, h: 98, stroke: theme.border, sw: 1 });
  inner += icon(meta.icon, 150 - 16, 32, 32, theme.text);
  inner += txt(150, 96, meta.label, { size: 14, fill: theme.text, anchor: 'middle' });
  const body = grp('pop', null, inner);
  return { name: `link-${key}`, w: 300, h: 130, theme, body, css: animCss(D), label: `${meta.label} — ${url}` };
}

function footerCard(theme) {
  const D = 12;
  const W = FULL;
  const H = 150;
  let body = txt(45, 58, '$ git push origin main', { size: 19, fill: theme.text, cls: 'fade' });
  body += txt(W - 45, 58, 'Everything up-to-date', {
    size: 15, fill: theme.shades[4], anchor: 'end', cls: 'note', delay: 0,
  });
  const count = 46;
  const size = 20;
  const gap = 6;
  const width = count * (size + gap) - gap;
  const x0 = (W - width) / 2;
  for (let i = 0; i < count; i++) {
    body += sq(x0 + i * (size + gap), 86, size, theme.shades[4], {
      rx: 3, cls: 'bar', delay: 200 + i * 18,
    });
  }
  const css =
    animCss(D) +
    `\n.note{animation:note ${D}s linear infinite}` +
    `\n.bar{animation:bar ${D}s linear infinite}` +
    `\n@keyframes bar{0%{fill:${theme.shades[0]}}22%{fill:${theme.shades[4]}}88%{fill:${theme.shades[4]}}94%,100%{fill:${theme.shades[0]}}}` +
    `\n@keyframes note{0%,30%{opacity:0;animation-timing-function:cubic-bezier(.16,1,.3,1)}36%{opacity:1}88%{opacity:1;animation-timing-function:cubic-bezier(.4,0,1,1)}94%,100%{opacity:0}}`;
  return { name: 'footer', w: W, h: H, theme, body, css, label: 'Footer — git push origin main, everything up-to-date' };
}

// ---------- README / preview ----------
function picture(name, alt, width, scheme, labels) {
  const label = labels.get(name) ?? name;
  if (scheme) {
    return `<img src="profile/cards/${name}-${scheme}.svg" alt="${esc(label)}" width="${width}">`;
  }
  return `<picture><source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg"><img src="profile/cards/${name}-dark.svg" alt="${esc(label)}" width="${width}"></picture>`;
}

const row = (items) => `<p align="center">${items.join('\n')}</p>`;
const wrapA = (url, pic) => `<a href="${esc(url)}">${pic}</a>`;

function typingPicture(cfg) {
  const param = (s) => encodeURIComponent(s).replace(/%20/g, '+');
  const lines = [cfg.role, 'Building with TypeScript and React', 'Interactive 3D web experiences']
    .map(param)
    .join(';');
  const url = `https://readme-typing-svg.demolab.com/?font=JetBrains+Mono&size=24&duration=3000&pause=800&color=E1141A&center=true&vCenter=true&width=620&height=50&lines=${lines}`;
  return `<img src="${esc(url)}" alt="Typing introduction" width="620">`;
}

function snakePicture(cfg, scheme) {
  const base = `https://raw.githubusercontent.com/${cfg.username}/${cfg.username}/output`;
  const alt = 'GitHub contribution grid snake animation';
  if (scheme) {
    return `<img src="${base}/github-contribution-grid-snake${scheme === 'dark' ? '-dark' : ''}.svg" alt="${alt}" width="100%">`;
  }
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${base}/github-contribution-grid-snake-dark.svg"><source media="(prefers-color-scheme: light)" srcset="${base}/github-contribution-grid-snake.svg"><img src="${base}/github-contribution-grid-snake.svg" alt="${alt}" width="100%"></picture>`;
}

function readmeBody(cfg, labels, scheme) {
  const blocks = [];
  blocks.push(row([typingPicture(cfg)]));
  blocks.push(row([picture('header', labels.get('header'), '100%', scheme, labels)]));
  blocks.push(row([picture('about', labels.get('about'), '100%', scheme, labels)]));
  blocks.push(row([picture('stack', labels.get('stack'), '100%', scheme, labels)]));
  blocks.push(row([
    picture('stats', labels.get('stats'), '49%', scheme, labels),
    picture('languages', labels.get('languages'), '49%', scheme, labels),
  ]));
  blocks.push(row([picture('streak', labels.get('streak'), '100%', scheme, labels)]));
  blocks.push(row([snakePicture(cfg, scheme)]));
  blocks.push(row(['<img src="metrics.svg" alt="GitHub metrics" width="100%">']));
  blocks.push(row([picture('projects', labels.get('projects'), '100%', scheme, labels)]));

  for (let i = 0; i < cfg.projects.length; i += 2) {
    const pair = cfg.projects.slice(i, i + 2).map((p, k) =>
      wrapA(p.url, picture(`project-${i + k + 1}`, labels.get(`project-${i + k + 1}`), '49%', scheme, labels)),
    );
    blocks.push(row(pair));
  }

  const linkEntries = Object.entries(cfg.links).slice(0, 4);
  if (linkEntries.length) {
    blocks.push(row(linkEntries.map(([key, url]) =>
      wrapA(url, picture(`link-${key}`, labels.get(`link-${key}`), '23%', scheme, labels)),
    )));
  }

  blocks.push(row([picture('footer', labels.get('footer'), '100%', scheme, labels)]));
  return blocks.join('\n\n') + '\n';
}

function previewPage(cfg, labels) {
  const panel = (scheme, title) =>
    `<section class="panel ${scheme}"><h2>${title}</h2>${readmeBody(cfg, labels, scheme)}</section>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Profile cards — light and dark</title>
<style>
body{margin:0;font-family:ui-monospace,Menlo,Consolas,monospace;background:#3a3233}
.col{max-width:1012px;margin:0 auto;padding:24px 0 48px}
h2{color:#f5e9e4;font-size:14px;letter-spacing:.08em;text-transform:uppercase}
img{vertical-align:middle}
p{text-align:center}
</style>
</head>
<body>
<div class="col">
${panel('dark', 'Dark')}
${panel('light', 'Light')}
</div>
</body>
</html>
`;
}

// ---------- main ----------
async function main() {
  const cfg = JSON.parse(await readFile(path.join(HERE, 'config.json'), 'utf8'));
  const data = await loadData(cfg);

  const builders = [
    (theme) => headerCard(theme, cfg),
    (theme) => aboutCard(theme, cfg),
    (theme) => stackCard(theme, cfg),
    (theme) => statsCard(theme, cfg, data),
    (theme) => languagesCard(theme, cfg, data),
    (theme) => streakCard(theme, cfg, data),
    (theme) => projectsHeadingCard(theme, cfg),
    ...cfg.projects.map((p, i) => (theme) => projectCard(theme, p, i)),
    ...Object.entries(cfg.links).slice(0, 4).map(([key, url]) => (theme) => linkCard(theme, key, url)),
    (theme) => footerCard(theme),
  ];

  const cardsDir = path.join(HERE, 'cards');
  await mkdir(cardsDir, { recursive: true });
  const pngDir = process.env.PREVIEW_PNG ? path.resolve(process.env.PREVIEW_PNG) : null;
  if (pngDir) await mkdir(pngDir, { recursive: true });

  const labels = new Map();
  let rendered = 0;
  for (const build of builders) {
    for (const themeName of ['light', 'dark']) {
      const spec = await build(THEMES[themeName]);
      const svg = await card(spec);
      const image = sharp(Buffer.from(svg));
      const meta = await image.metadata();
      if (meta.width !== spec.w || meta.height !== spec.h) {
        throw new Error(`${spec.name}-${themeName} is ${meta.width}x${meta.height}, expected ${spec.w}x${spec.h}`);
      }
      await writeFile(path.join(cardsDir, `${spec.name}-${themeName}.svg`), svg, 'utf8');
      if (pngDir) await image.png().toFile(path.join(pngDir, `${spec.name}-${themeName}.png`));
      if (!labels.has(spec.name)) labels.set(spec.name, spec.label);
      rendered += 1;
    }
  }

  await writeFile(path.join(ROOT, 'README.md'), readmeBody(cfg, labels, undefined), 'utf8');
  await writeFile(path.join(ROOT, 'preview.html'), previewPage(cfg, labels), 'utf8');
  console.log(`Rendered ${rendered} SVGs → profile/cards/`);
  console.log(`Wrote README.md and preview.html${data.sample ? ' (sample data)' : ''}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
