// Embervault renderer.
//
// Every screen is drawn to a fixed 1280x480 canvas with plain 2D calls
// (fillRect / arc / ellipse / lines / fillText only — no images, no
// gradients, no external assets). That constraint is deliberate: the
// exact same code renders in the browser and in the offline screenshot
// recorder (tools/record-shots.mjs replays these draw calls through a
// recording stub), so the store screenshots can never drift from the
// real game.
//
// render() is a pure function of (run, ui): it mutates nothing except
// caching enemy screen positions for floating text, and it returns the
// frame's clickable hit-regions. main.js hit-tests clicks against that
// list (last drawn = topmost) and owns all state changes.

import {
  CARDS, RELICS, POTIONS,
  cardDef, intentOf, reachable, rarityOf, incomingDamage, previewDamage,
} from './engine.js';

export const W = 1280;
export const H = 480;

// Palette: parchment ink on deep vault blue, amber lantern light as the
// accent, teal flood-water as the secondary. Rarity gems reuse the same
// family so a rare card reads as "lantern-lit" at a glance.
const INK = '#f3e9d2';
const DIM = '#b8ab8c';
const AMBER = '#ffb84d';
const RED = '#ff6b5e';
const TEAL = '#39d0c4';
const GREEN = '#8be26b';
const RARITY_COLOR = { common: '#b8ab8c', uncommon: '#39d0c4', rare: '#ffb84d' };
const KIND_COLOR = { attack: '#8c3b2e', skill: '#2e5d6b', power: '#5d3a7a' };
const NODE_META = {
  battle: ['⚔', 'Battle', '#c96f4a'],
  elite: ['♛', 'Elite', '#e04a6b'],
  rest: ['☾', 'Rest', '#6bbf73'],
  shop: ['¤', 'Shop', '#e8c34a'],
  event: ['?', 'Event', '#7a9be0'],
  boss: ['☠', 'BOSS', '#ff3b30'],
};
const SERIF = 'Georgia, serif';

// ---------------------------------------------------------------------------
// Primitive helpers
// ---------------------------------------------------------------------------

/** Trace a rounded-rectangle path (caller fills/strokes). */
function roundedPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - r);
  ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + r);
  ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

/** Filled rounded box with an optional 2px stroke. */
function box(ctx, x, y, w, h, fill, stroke, r = 10) {
  roundedPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** One line of vertically-centred text. */
function text(ctx, s, x, y, size = 16, color = INK, align = 'left', bold = false) {
  ctx.fillStyle = color;
  ctx.font = (bold ? '700 ' : '') + size + 'px ' + SERIF;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

/** Centre-aligned word wrap; returns the y of the last line. */
function wrap(ctx, s, x, y, maxW, size, color, lh = 17) {
  ctx.font = size + 'px ' + SERIF;
  const words = s.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    if (ctx.measureText(line + ' ' + word).width > maxW && line) {
      text(ctx, line, x, yy, size, color, 'center');
      line = word;
      yy += lh;
    } else {
      line = line ? line + ' ' + word : word;
    }
  }
  if (line) text(ctx, line, x, yy, size, color, 'center');
  return yy;
}

/** Width of a bold label at a size, for sizing pills around text. */
function boldWidth(ctx, label, size) {
  ctx.font = '700 ' + size + 'px ' + SERIF;
  return ctx.measureText(label).width;
}

/** Clickable button: draws itself and registers its hit-region. */
function button(ctx, hits, x, y, w, h, label, action, fill = '#8c5a2e', size = 18) {
  box(ctx, x, y, w, h, fill, AMBER, 12);
  text(ctx, label, x + w / 2, y + h / 2 + 1, size, '#fff6e0', 'center', true);
  hits.push({ x, y, w, h, action });
}

// ---------------------------------------------------------------------------
// Backdrop and top bar
// ---------------------------------------------------------------------------

/**
 * The flooded vault itself: layered blue strata, six stone arches,
 * seven swaying hanging lanterns and a band of flood water with moving
 * highlights. Animation is driven by run.tick, which the screenshot
 * presets pin to a fixed value so recorded frames are deterministic.
 */
function drawBackdrop(ctx, run) {
  ctx.fillStyle = '#101826';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#16233a';
  ctx.fillRect(0, 0, W, 300);
  ctx.fillStyle = '#1d2f4a';
  ctx.fillRect(0, 300, W, 60);
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 360, W, 120);

  ctx.strokeStyle = 'rgba(120,150,200,0.25)';
  ctx.lineWidth = 10;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(110 + i * 215, 330, 105, Math.PI, 0);
    ctx.stroke();
  }

  for (let i = 0; i < 7; i++) {
    const x = 80 + i * 185;
    const sway = Math.sin((run.tick || 0) / 40 + i) * 3;
    ctx.strokeStyle = 'rgba(200,180,140,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 44);
    ctx.lineTo(x + sway, 54);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,184,77,0.13)';
    ctx.beginPath();
    ctx.arc(x + sway, 63, 15, 0, 7);
    ctx.fill();
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.arc(x + sway, 63, 5, 0, 7);
    ctx.fill();
    ctx.strokeStyle = '#7a5a2e';
    ctx.strokeRect(x + sway - 7, 54, 14, 17);
  }

  ctx.fillStyle = 'rgba(57,208,196,0.14)';
  ctx.fillRect(0, 322, W, 38);
  ctx.strokeStyle = 'rgba(57,208,196,0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const x = (i * 117 + ((run.tick || 0) % 60)) % W;
    ctx.beginPath();
    ctx.moveTo(x, 336 + (i % 3) * 8);
    ctx.lineTo(x + 42, 336 + (i % 3) * 8);
    ctx.stroke();
  }
}

/**
 * Persistent status strip: title, HP (number + bar), gold, deck size
 * (clickable, opens the deck viewer), floor, potion-belt summary and
 * relic icons with a hover tooltip. Everything a deckbuilder player
 * checks between rooms is visible without opening a menu.
 */
function drawTopBar(ctx, run, hits, ui) {
  ctx.fillStyle = 'rgba(8,12,22,0.92)';
  ctx.fillRect(0, 0, W, 44);
  ctx.strokeStyle = '#3d5478';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(W, 44);
  ctx.stroke();

  text(ctx, '★ EMBERVAULT', 18, 23, 20, AMBER, 'left', true);
  text(ctx, '♥ ' + run.hp + '/' + run.maxHp, 250, 23, 18, run.hp <= 18 ? RED : INK, 'left', true);
  box(ctx, 340, 15, 130, 15, '#33222a', '#6b4350', 7);
  box(ctx, 342, 17, Math.max(0, 126 * run.hp / run.maxHp), 11, run.hp <= 18 ? RED : '#e05260', null, 5);
  text(ctx, '¤ ' + run.gold + ' gold', 495, 23, 18, '#e8c34a', 'left', true);
  text(ctx, '▭ Deck: ' + run.deck.length + ' (D)', 612, 23, 17, INK, 'left', true);
  if (hits) hits.push({ x: 608, y: 4, w: 150, h: 38, action: 'deck' });
  text(ctx, 'Floor ' + Math.min(9, run.floor + 1) + ' / 9', 778, 23, 17, DIM, 'left', true);

  // Potion belt summary (the clickable flasks live on the battle screen).
  for (let i = 0; i < 2; i++) {
    const x = 932 + i * 34;
    const id = (run.potions || [])[i];
    ctx.fillStyle = id ? POTIONS[id].color : '#26314a';
    ctx.beginPath();
    ctx.arc(x, 22, 13, 0, 7);
    ctx.fill();
    ctx.strokeStyle = id ? '#fff6e0' : '#3d5478';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, id ? '⚗' : '·', x, 23, 14, '#fff', 'center', true);
  }

  run.relics.forEach((relicId, i) => {
    const x = 1018 + i * 30;
    if (x > 1252) return;
    ctx.fillStyle = ui && ui.hoverRelic === i ? '#4a5d84' : '#2a3d5c';
    ctx.beginPath();
    ctx.arc(x, 22, 13, 0, 7);
    ctx.fill();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const glyph = RELICS[relicId].icon === 'coin' ? '¤'
      : RELICS[relicId].icon === 'key' ? '⚷' : '✦';
    text(ctx, glyph, x, 23, 13, AMBER, 'center', true);
    if (hits) hits.push({ x: x - 14, y: 6, w: 28, h: 32, action: 'relic', idx: i });
  });

  if (ui && ui.hoverRelic >= 0 && run.relics[ui.hoverRelic]) {
    const relic = RELICS[run.relics[ui.hoverRelic]];
    const label = relic.name + ' — ' + relic.text;
    const tw = boldWidth(ctx, label, 15) + 28;
    box(ctx, W - tw - 14, 50, tw, 30, 'rgba(8,12,22,0.95)', AMBER, 9);
    text(ctx, label, W - tw / 2 - 14, 66, 15, INK, 'center', true);
  }
}

// ---------------------------------------------------------------------------
// Icons and cards
// ---------------------------------------------------------------------------

/**
 * Hand-drawn card/relic icons from paths and glyphs. `s` is the nominal
 * half-size; every icon is centred on (x, y).
 */
function drawIcon(ctx, name, x, y, s, color) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  if (name === 'flame' || name === 'pyre') {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.quadraticCurveTo(x + s, y, x + s * 0.55, y + s * 0.8);
    ctx.quadraticCurveTo(x, y + s * 1.15, x - s * 0.55, y + s * 0.8);
    ctx.quadraticCurveTo(x - s, y, x, y - s);
    ctx.fill();
  } else if (name === 'shield' || name === 'wall') {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.85, y - s * 0.55);
    ctx.lineTo(x + s * 0.85, y + s * 0.3);
    ctx.quadraticCurveTo(x + s * 0.8, y + s, x, y + s * 1.1);
    ctx.quadraticCurveTo(x - s * 0.8, y + s, x - s * 0.85, y + s * 0.3);
    ctx.lineTo(x - s * 0.85, y - s * 0.55);
    ctx.closePath();
    ctx.fill();
  } else if (name === 'sword') {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.7, y + s);
    ctx.lineTo(x + s * 0.75, y - s * 0.95);
    ctx.lineTo(x + s, y - s * 0.7);
    ctx.lineTo(x - s * 0.35, y + s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - s, y + s * 0.55);
    ctx.lineTo(x - s * 0.45, y + s);
    ctx.stroke();
  } else if (name === 'eye') {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.85, 0, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, s * 0.38, 0, 7);
    ctx.fill();
  } else if (name === 'drop') {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.quadraticCurveTo(x + s * 0.85, y + s * 0.45, x, y + s);
    ctx.quadraticCurveTo(x - s * 0.85, y + s * 0.45, x, y - s);
    ctx.fill();
  } else if (name === 'wave') {
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.arc(x + i * s * 0.62, y + (i % 2) * 4, s * 0.42, Math.PI, 0);
      ctx.stroke();
    }
  } else if (name === 'heart') {
    ctx.beginPath();
    ctx.moveTo(x, y + s);
    ctx.quadraticCurveTo(x - s * 1.25, y - s * 0.1, x - s * 0.55, y - s * 0.8);
    ctx.quadraticCurveTo(x, y - s * 1.05, x + s * 0.55, y - s * 0.8);
    ctx.quadraticCurveTo(x + s * 1.25, y - s * 0.1, x, y + s);
    ctx.fill();
  } else if (name === 'bell') {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.8, Math.PI, 0);
    ctx.lineTo(x + s, y + s * 0.75);
    ctx.lineTo(x - s, y + s * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y + s, s * 0.22, 0, 7);
    ctx.fill();
  } else if (name === 'coin') {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.85, 0, 7);
    ctx.fill();
    text(ctx, '¤', x, y + 1, s, '#5c4a12', 'center', true);
  } else if (name === 'mirror' || name === 'glyph') {
    ctx.beginPath();
    ctx.arc(x, y - s * 0.25, s * 0.7, 0, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.45);
    ctx.lineTo(x, y + s);
    ctx.stroke();
  } else if (['star', 'twin', 'arc', 'veil', 'up', 'key'].includes(name)) {
    const glyph = { star: '✦', twin: '✦✦', arc: '◠', veil: '≋', up: '▲', key: '⚷' }[name];
    text(ctx, glyph, x, y, s * 1.5, color, 'center', true);
  } else {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.7, 0, 7);
    ctx.fill();
  }
}

/**
 * One card face, used at three sizes (hand, reward draft, shop). Layout:
 * kind-coloured name banner with the Energy orb overlapping its left
 * edge, an art window with the icon and a rarity gem on its lower rim,
 * kind/rarity line, rules text, and an optional keyboard hint. Selected
 * cards lift and glow; hovered cards lift a little. Returns the drawn
 * rectangle (after lift) for hit-testing.
 */
export function drawCard(ctx, inst, x, y, w, h, opts = {}) {
  const def = cardDef(inst);
  y += opts.selected ? -16 : opts.hover ? -8 : 0;
  if (opts.selected) {
    ctx.fillStyle = 'rgba(255,184,77,0.35)';
    roundedPath(ctx, x - 5, y - 5, w + 10, h + 10, 14);
    ctx.fill();
  }
  box(ctx, x, y, w, h, opts.dim ? '#4a4238' : '#f0dfba', opts.selected ? AMBER : '#8a6d3b', 11);
  box(ctx, x + 5, y + 5, w - 10, 30, KIND_COLOR[def.kind], null, 8);

  // Shrink the name until it fits beside the cost orb.
  let nameSize = w > 130 ? 16 : 13;
  ctx.font = '700 ' + nameSize + 'px ' + SERIF;
  while (ctx.measureText(def.name).width > w - 52 && nameSize > 9) {
    nameSize -= 0.5;
    ctx.font = '700 ' + nameSize + 'px ' + SERIF;
  }
  text(ctx, def.name, x + w / 2 + 13, y + 21, nameSize, '#fff6e0', 'center', true);

  // Energy cost orb (dull red when unaffordable).
  ctx.fillStyle = opts.affordable === false ? '#7a4a42' : '#1d7a8c';
  ctx.beginPath();
  ctx.arc(x + 17, y + 19, 15, 0, 7);
  ctx.fill();
  ctx.strokeStyle = '#d9f4f2';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, String(def.cost), x + 17, y + 20, 19, '#ffffff', 'center', true);

  // Art window, icon, rarity gem.
  box(ctx, x + 10, y + 40, w - 20, h * 0.30, '#1d2f4a', '#8a6d3b', 7);
  drawIcon(ctx, def.icon, x + w / 2, y + 40 + h * 0.15, Math.min(20, w * 0.15), AMBER);
  const rarity = rarityOf(def.id);
  ctx.fillStyle = RARITY_COLOR[rarity];
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y + 40 + h * 0.30 - 5);
  ctx.lineTo(x + w / 2 + 5, y + 43 + h * 0.30);
  ctx.lineTo(x + w / 2, y + 46 + h * 0.30);
  ctx.lineTo(x + w / 2 - 5, y + 43 + h * 0.30);
  ctx.closePath();
  ctx.fill();

  text(ctx,
    def.kind.toUpperCase() + ' · ' + rarity.toUpperCase() + (def.exhaust ? ' · EXHAUST' : ''),
    x + w / 2, y + 55 + h * 0.30, 10.5, '#7a5a2e', 'center', true);
  if (w > 130) wrap(ctx, def.text, x + w / 2, y + 73 + h * 0.30, w - 18, 15, '#3a2c18', 15);
  else wrap(ctx, def.text, x + w / 2, y + 66 + h * 0.30, w - 16, 11.5, '#3a2c18', 13.5);
  if (opts.key) text(ctx, opts.key, x + w - 13, y + h - 12, 12, '#8a6d3b', 'center', true);
  return { x, y, w, h };
}

/** HP bar with numeric label and an optional Block shield badge. */
function drawHpBar(ctx, x, y, w, hp, max, block) {
  box(ctx, x, y, w, 17, '#2b1d24', '#7a4a55', 8);
  box(ctx, x + 2, y + 2, Math.max(0, (w - 4) * hp / max), 13, '#d94f5c', null, 6);
  text(ctx, hp + ' / ' + max, x + w / 2, y + 9, 13, '#ffffff', 'center', true);
  if (block > 0) {
    ctx.fillStyle = '#3a7ca5';
    ctx.beginPath();
    ctx.arc(x - 4, y + 8, 14, 0, 7);
    ctx.fill();
    ctx.strokeStyle = '#cfe9f7';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, String(block), x - 4, y + 9, 14, '#fff', 'center', true);
  }
}

// ---------------------------------------------------------------------------
// Figures (player, boss, enemies) — all procedural shapes
// ---------------------------------------------------------------------------

/**
 * The cloaked lantern-keeper. The same figure, recoloured and with red
 * eyes, is the First Keeper boss: the mirror-match is the point.
 */
function drawKeeperFigure(ctx, x, y, s, hue, boss) {
  // Ground shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(x, y + 92 * s, 52 * s, 12 * s, 0, 0, 7);
  ctx.fill();
  // Cloak.
  ctx.fillStyle = boss ? '#3a2c4a' : '#274b5c';
  ctx.beginPath();
  ctx.moveTo(x, y - 78 * s);
  ctx.quadraticCurveTo(x + 52 * s, y - 40 * s, x + 46 * s, y + 90 * s);
  ctx.lineTo(x - 46 * s, y + 90 * s);
  ctx.quadraticCurveTo(x - 52 * s, y - 40 * s, x, y - 78 * s);
  ctx.fill();
  ctx.strokeStyle = boss ? '#8a6bd9' : TEAL;
  ctx.lineWidth = 3;
  ctx.stroke();
  // Face and hood.
  ctx.fillStyle = '#e8c9a0';
  ctx.beginPath();
  ctx.arc(x, y - 58 * s, 24 * s, 0, 7);
  ctx.fill();
  ctx.fillStyle = boss ? '#241a33' : '#17303d';
  ctx.beginPath();
  ctx.arc(x, y - 66 * s, 27 * s, Math.PI * 0.95, Math.PI * 2.05);
  ctx.fill();
  ctx.fillStyle = boss ? RED : '#20303d';
  ctx.beginPath();
  ctx.arc(x - 9 * s, y - 58 * s, 3.4 * s, 0, 7);
  ctx.arc(x + 9 * s, y - 58 * s, 3.4 * s, 0, 7);
  ctx.fill();
  // Scarf, belt with pouches, cloak trim.
  ctx.fillStyle = boss ? '#8a6bd9' : '#c96f4a';
  ctx.beginPath();
  ctx.ellipse(x, y - 32 * s, 27 * s, 10 * s, 0, 0, 7);
  ctx.fill();
  ctx.fillRect(x + 14 * s, y - 30 * s, 11 * s, 34 * s);
  ctx.fillStyle = '#8a6d3b';
  ctx.fillRect(x - 40 * s, y + 26 * s, 80 * s, 9 * s);
  ctx.fillStyle = AMBER;
  ctx.fillRect(x - 7 * s, y + 25 * s, 14 * s, 11 * s);
  ctx.fillStyle = '#5c4a2e';
  ctx.fillRect(x - 34 * s, y + 35 * s, 16 * s, 18 * s);
  ctx.fillRect(x + 20 * s, y + 35 * s, 16 * s, 18 * s);
  ctx.strokeStyle = boss ? '#8a6bd9' : TEAL;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 44 * s, y + 84 * s);
  ctx.lineTo(x + 44 * s, y + 84 * s);
  ctx.stroke();
  // Lantern on a pole, with its halo.
  const lx = x + 58 * s;
  const ly = y - 18 * s;
  ctx.strokeStyle = '#8a6d3b';
  ctx.lineWidth = 4 * s;
  ctx.beginPath();
  ctx.moveTo(x + 30 * s, y + 40 * s);
  ctx.lineTo(lx, ly - 26 * s);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,184,77,0.28)';
  ctx.beginPath();
  ctx.arc(lx, ly, 34 * s, 0, 7);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(lx - 13 * s, ly - 17 * s, 26 * s, 34 * s);
  drawIcon(ctx, 'flame', lx, ly, 11 * s, AMBER);
}

/**
 * One enemy by body plan: mite/crab (shell + legs, crab adds claws),
 * eel (thick S-curve), moth (wings + antennae), shade (tattered cloak),
 * warden/golem (stone bell body), keeper (the boss figure). Colour is
 * derived from the enemy's hue so variants stay distinct.
 */
function drawEnemyFigure(ctx, enemy, x, y, s) {
  const body = 'hsl(' + enemy.hue + ',55%,52%)';
  const dark = 'hsl(' + enemy.hue + ',50%,30%)';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(x, y + 78 * s, 54 * s, 11 * s, 0, 0, 7);
  ctx.fill();
  if (enemy.shape === 'keeper') {
    drawKeeperFigure(ctx, x, y - 6, s * 1.18, enemy.hue, true);
    return;
  }
  ctx.fillStyle = body;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 3;

  if (enemy.shape === 'mite' || enemy.shape === 'crab') {
    ctx.beginPath();
    ctx.ellipse(x, y + 22 * s, 56 * s, 40 * s, 0, 0, 7);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 5 * s;
    ctx.strokeStyle = dark;
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x + dir * 42 * s, y + (18 + i * 16) * s);
        ctx.lineTo(x + dir * 78 * s, y + (44 + i * 15) * s);
        ctx.stroke();
      }
    }
    if (enemy.shape === 'crab') {
      for (const dir of [-1, 1]) {
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(x + dir * 66 * s, y - 26 * s, 24 * s, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else if (enemy.shape === 'eel') {
    ctx.lineWidth = 26 * s;
    ctx.strokeStyle = body;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 70 * s, y + 62 * s);
    ctx.quadraticCurveTo(x - 10 * s, y - 52 * s, x + 38 * s, y + 6 * s);
    ctx.quadraticCurveTo(x + 66 * s, y + 40 * s, x + 52 * s, y - 34 * s);
    ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x + 52 * s, y - 40 * s, 24 * s, 0, 7);
    ctx.fill();
  } else if (enemy.shape === 'moth') {
    for (const dir of [-1, 1]) {
      ctx.fillStyle = 'hsla(' + enemy.hue + ',60%,62%,0.85)';
      ctx.beginPath();
      ctx.ellipse(x + dir * 52 * s, y - 8 * s, 52 * s, 30 * s, dir * -0.55, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(x + dir * 42 * s, y + 34 * s, 38 * s, 22 * s, dir * 0.5, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.ellipse(x, y + 14 * s, 20 * s, 46 * s, 0, 0, 7);
    ctx.fill();
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + dir * 8 * s, y - 30 * s);
      ctx.quadraticCurveTo(x + dir * 34 * s, y - 66 * s, x + dir * 48 * s, y - 58 * s);
      ctx.stroke();
    }
  } else if (enemy.shape === 'shade') {
    ctx.fillStyle = 'hsla(' + enemy.hue + ',55%,45%,0.9)';
    ctx.beginPath();
    ctx.moveTo(x, y - 72 * s);
    ctx.quadraticCurveTo(x + 50 * s, y - 30 * s, x + 42 * s, y + 66 * s);
    for (let i = 0; i < 5; i++) {
      ctx.lineTo(x + (34 - i * 17) * s, y + (52 + (i % 2) * 22) * s);
    }
    ctx.quadraticCurveTo(x - 50 * s, y - 30 * s, x, y - 72 * s);
    ctx.fill();
    ctx.stroke();
  } else {
    // Warden / golem: stone bell-body with a hanging ring.
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(x - 30 * s, y - 66 * s);
    ctx.lineTo(x + 30 * s, y - 66 * s);
    ctx.quadraticCurveTo(x + 58 * s, y + 10 * s, x + 62 * s, y + 66 * s);
    ctx.lineTo(x - 62 * s, y + 66 * s);
    ctx.quadraticCurveTo(x - 58 * s, y + 10 * s, x - 30 * s, y - 66 * s);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = dark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 52 * s, y + 34 * s);
    ctx.lineTo(x + 52 * s, y + 34 * s);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 80 * s, 14 * s, 0, 7);
    ctx.stroke();
  }

  // Eyes: pale with dark pupils, placed per body plan.
  const eyeY = enemy.shape === 'eel' ? y - 44 * s
    : enemy.shape === 'mite' || enemy.shape === 'crab' ? y + 6 * s
    : y - 34 * s;
  const eyeX = enemy.shape === 'eel' ? x + 46 * s : x;
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(eyeX - 13 * s, eyeY, 5 * s, 0, 7);
  ctx.arc(eyeX + 13 * s, eyeY, 5 * s, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#201408';
  ctx.beginPath();
  ctx.arc(eyeX - 13 * s, eyeY, 2.4 * s, 0, 7);
  ctx.arc(eyeX + 13 * s, eyeY, 2.4 * s, 0, 7);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Battle screen
// ---------------------------------------------------------------------------

function drawBattle(ctx, run, hits, ui) {
  const battle = run.battle;
  const heading = battle.kind === 'boss'
    ? '☠ THE FIRST KEEPER — final room'
    : battle.kind === 'elite'
      ? '♛ Elite battle'
      : '⚔ Battle — floor ' + (run.floor + 1);
  text(ctx, heading, 640, 62, 17, DIM, 'center', true);

  // --- player side ---
  drawKeeperFigure(ctx, 205, 205, 1.05, 190, false);
  text(ctx, 'Lantern-Keeper (you)', 205, 118, 16, INK, 'center', true);
  drawHpBar(ctx, 125, 302, 165, run.hp, run.maxHp, battle.block);
  const playerStatus = [];
  if (battle.strength) playerStatus.push('▲ STR ' + battle.strength);
  if (battle.furnace) playerStatus.push('♨ Furnace ' + battle.furnace);
  if (battle.weak) playerStatus.push('▼ Weak ' + battle.weak);
  if (run.relics.includes('crown') && !battle.attackedThisTurn) {
    playerStatus.push('♛ Crown +4 ready');
  }
  if (playerStatus.length) {
    text(ctx, playerStatus.join('   '), 248, 332, 14, AMBER, 'center', true);
  }

  // Incoming-damage warning: telegraphed total vs Block, no mental maths.
  const incoming = incomingDamage(run);
  if (incoming > 0) {
    const through = Math.max(0, incoming - battle.block);
    const label = through > 0
      ? '⚠ Incoming ' + incoming + ' · Block ' + battle.block + ' → lose ' + through + ' HP'
      : '◆ Incoming ' + incoming + ' · Block ' + battle.block + ' → fully blocked';
    const tw = boldWidth(ctx, label, 15) + 28;
    box(ctx, 205 - tw / 2, 76, tw, 30,
      through > 0 ? 'rgba(92,35,32,0.92)' : 'rgba(30,70,60,0.92)',
      through > 0 ? RED : TEAL, 15);
    text(ctx, label, 205, 92, 15, '#fff', 'center', true);
  }

  // Potion belt: two flasks, click or Q/W to drink (free action).
  (run.potions || []).forEach((id, i) => {
    const x = 14;
    const y = 152 + i * 34;
    const potion = POTIONS[id];
    const armed = ui && ui.armedPotion === i;
    box(ctx, x, y - 13, 134, 26,
      armed ? '#5c4a12' : 'rgba(8,12,22,0.88)',
      armed ? AMBER : potion.color, 13);
    ctx.fillStyle = potion.color;
    ctx.beginPath();
    ctx.arc(x + 16, y, 9, 0, 7);
    ctx.fill();
    text(ctx, (i === 0 ? 'Q ' : 'W ') + potion.name, x + 30, y + 1, 12.5, INK, 'left', true);
    hits.push({ x, y: y - 13, w: 134, h: 26, action: 'potion', idx: i });
  });
  if (ui && ui.armedPotion >= 0 && run.potions[ui.armedPotion]) {
    text(ctx,
      'Click an enemy to throw the ' + POTIONS[run.potions[ui.armedPotion]].name + ' (Esc to cancel)',
      640, 352, 16, AMBER, 'center', true);
  }

  // --- enemy side ---
  battle.enemies.forEach((enemy, i) => {
    const count = battle.enemies.length;
    const ex = count === 1 ? 900 : 700 + i * 215;
    const scale = enemy.boss ? 1.25 : enemy.elite ? 1.12 : 0.98;
    enemy._x = ex;
    enemy._y = 208;
    if (enemy.dead) ctx.globalAlpha = 0.25;
    drawEnemyFigure(ctx, enemy, ex, 208, scale);
    ctx.globalAlpha = 1;

    if (enemy.dead) {
      text(ctx, enemy.name + ' — defeated', ex, 300, 15, DIM, 'center');
      return;
    }
    const intent = intentOf(enemy);
    const intentLabel = 'Intent: ' + intent.label;
    const intentW = boldWidth(ctx, intentLabel, 16) + 26;
    box(ctx, ex - intentW / 2, 92, intentW, 30,
      intent.type === 'atk' ? '#5c2320' : '#274b5c',
      intent.type === 'atk' ? RED : TEAL, 15);
    text(ctx, intentLabel, ex, 108, 16, '#fff', 'center', true);
    text(ctx, enemy.name + (enemy.elite ? ' (elite)' : ''), ex, 138, 16, INK, 'center', true);
    drawHpBar(ctx, ex - 82, 302, 165, Math.max(0, enemy.hp), enemy.maxHp, enemy.block);

    const status = [];
    if (enemy.burn) status.push('♨ Burn ' + enemy.burn);
    if (enemy.vuln) status.push('◎ Vuln ' + enemy.vuln);
    if (enemy.weak) status.push('▼ Weak ' + enemy.weak);
    if (enemy.strength) status.push('▲ STR ' + enemy.strength);
    if (status.length) text(ctx, status.join('  '), ex, 332, 14, AMBER, 'center', true);

    // Damage preview for the selected/hovered card, straight from the
    // engine so it can never disagree with resolution.
    const focus = battle.selected >= 0 ? battle.selected : (ui ? ui.hoverCard : -1);
    if (focus >= 0 && battle.hand[focus]) {
      const dmg = previewDamage(run, battle.hand[focus], enemy);
      if (dmg > 0) {
        const lethal = dmg - enemy.block >= enemy.hp;
        const label = '→ ' + dmg + (lethal ? '  LETHAL' : ' dmg');
        const tw = boldWidth(ctx, label, 15) + 22;
        box(ctx, ex - tw / 2, 160, tw, 27,
          lethal ? 'rgba(92,35,32,0.95)' : 'rgba(8,12,22,0.9)',
          lethal ? RED : AMBER, 13);
        text(ctx, label, ex, 174, 15, lethal ? '#ffd9d4' : AMBER, 'center', true);
      }
    }
    hits.push({ x: ex - 85, y: 130, w: 170, h: 185, action: 'enemy', idx: i });
  });

  // Latest log line, top-left under the bar so it never collides with
  // statuses or cards; transient message / selection hint centre-stage.
  text(ctx, run.log[run.log.length - 1] || '', 18, 57, 13.5, DIM, 'left');
  if (run.message) text(ctx, run.message, 640, 352, 16, RED, 'center', true);
  if (battle.selected >= 0 && battle.hand[battle.selected]) {
    const def = cardDef(battle.hand[battle.selected]);
    text(ctx,
      'Selected: ' + def.name + ' — click an enemy to play it (Esc to cancel)',
      640, 352, 16, AMBER, 'center', true);
  }

  // --- bottom row: draw pile, Energy orb, hand, discard, End Turn ---
  box(ctx, 22, 386, 74, 82, '#274b5c', TEAL, 9);
  text(ctx, '▭', 59, 414, 30, INK, 'center');
  text(ctx, 'Draw ' + battle.drawPile.length, 59, 446, 14, INK, 'center', true);
  text(ctx, 'DECK ' + run.deck.length, 59, 374, 13, DIM, 'center', true);

  ctx.fillStyle = '#1d7a8c';
  ctx.beginPath();
  ctx.arc(150, 420, 40, 0, 7);
  ctx.fill();
  ctx.strokeStyle = '#d9f4f2';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.arc(150, 420, 31, 0, 7);
  ctx.fill();
  text(ctx, battle.energy + '/' + battle.maxEnergy, 150, 416, 24, '#fff', 'center', true);
  text(ctx, 'ENERGY', 150, 440, 11, '#d9f4f2', 'center', true);
  for (let i = 0; i < battle.maxEnergy; i++) {
    ctx.fillStyle = i < battle.energy ? AMBER : '#3d5478';
    ctx.beginPath();
    ctx.arc(128 + i * 22, 372, 7, 0, 7);
    ctx.fill();
  }

  // Hand fans out from centre; spacing tightens beyond six cards so a
  // full 10-card hand still fits between the piles.
  const handSize = battle.hand.length;
  const cardW = 124;
  const gap = handSize > 6 ? 92 : 132;
  const totalW = gap * (handSize - 1) + cardW;
  const startX = 640 - totalW / 2 + 30;
  battle.hand.forEach((inst, i) => {
    const def = cardDef(inst);
    const rect = drawCard(ctx, inst, startX + i * gap, 340, cardW, 136, {
      selected: battle.selected === i,
      hover: ui.hoverCard === i,
      affordable: def.cost <= battle.energy,
      key: String(i + 1),
    });
    hits.push({ ...rect, action: 'card', idx: i });
  });
  if (!handSize) text(ctx, 'Hand empty — end your turn (Space)', 670, 408, 17, DIM, 'center');

  box(ctx, 1062, 386, 74, 82, '#4a4238', DIM, 9);
  text(ctx, '▭', 1099, 414, 30, DIM, 'center');
  text(ctx, 'Discard ' + battle.discard.length, 1099, 446, 14, INK, 'center', true);
  button(ctx, hits, 1150, 392, 112, 62, 'End Turn ↵', 'endTurn', '#8c3b2e', 17);
  text(ctx, 'Turn ' + battle.turn, 1206, 374, 14, DIM, 'center', true);
}

// ---------------------------------------------------------------------------
// Map screen
// ---------------------------------------------------------------------------

function nodePosition(node) {
  return {
    x: 92 + node.col * 137,
    y: node.col === 0 || node.col === 8 ? 238 : 148 + node.row * 92,
  };
}

function drawMap(ctx, run, hits, ui) {
  text(ctx, '◆  THE FLOODED VAULT — choose your next room', 640, 80, 24, AMBER, 'center', true);
  text(ctx,
    'Every path ends at the First Keeper. Battles earn cards, elites earn relics, rest heals or upgrades.',
    640, 104, 15, DIM, 'center');
  const canEnter = reachable(run).map((n) => n.id);
  const allNodes = run.map.flat();

  // Paths first, so nodes draw over the line ends. Reachable routes glow.
  for (const column of run.map) {
    for (const node of column) {
      const from = nodePosition(node);
      for (const nextId of node.next) {
        const target = allNodes.find((m) => m.id === nextId);
        const to = nodePosition(target);
        const active = canEnter.includes(nextId) && (run.node === node.id || !run.node);
        ctx.strokeStyle = active ? 'rgba(255,184,77,0.95)' : 'rgba(140,160,200,0.35)';
        ctx.lineWidth = active ? 4 : 2;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
    }
  }

  for (const column of run.map) {
    for (const node of column) {
      const pos = nodePosition(node);
      const [glyph, label, color] = NODE_META[node.kind];
      const isReachable = canEnter.includes(node.id);
      const isCurrent = run.node === node.id;
      const radius = node.kind === 'boss' ? 40 : 31;
      if (isReachable) {
        ctx.fillStyle = 'rgba(255,184,77,0.30)';
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, radius + 11 + Math.sin((run.tick || 0) / 12) * 3, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = node.done && !isCurrent ? '#33415c' : color;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, 7);
      ctx.fill();
      ctx.strokeStyle = isCurrent ? '#fff' : isReachable ? AMBER : '#8fa3c4';
      ctx.lineWidth = isReachable || isCurrent ? 4 : 2;
      ctx.stroke();
      text(ctx, node.done && !isCurrent ? '✓' : glyph, pos.x, pos.y + 1,
        node.kind === 'boss' ? 30 : 24, '#fff', 'center', true);
      text(ctx, label, pos.x, pos.y + radius + 15, 14,
        isReachable ? AMBER : DIM, 'center', true);
      if (isCurrent) {
        text(ctx, '▼ you are here', pos.x, pos.y - radius - 16, 14, '#fff', 'center', true);
      }
      if (isReachable) {
        // Number badge matching the 1-9 keyboard shortcut.
        const keyNo = canEnter.indexOf(node.id) + 1;
        ctx.fillStyle = '#101826';
        ctx.beginPath();
        ctx.arc(pos.x + radius - 2, pos.y - radius + 2, 11, 0, 7);
        ctx.fill();
        ctx.strokeStyle = AMBER;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        text(ctx, String(keyNo), pos.x + radius - 2, pos.y - radius + 3, 13, AMBER, 'center', true);
        hits.push({
          x: pos.x - radius - 6,
          y: pos.y - radius - 6,
          w: (radius + 6) * 2,
          h: (radius + 6) * 2,
          action: 'node',
          node,
        });
      }
    }
  }

  // Deck strip: the whole deck summarised under the map.
  const counts = {};
  run.deck.forEach((c) => {
    const name = cardDef(c).name;
    counts[name] = (counts[name] || 0) + 1;
  });
  const strip = Object.entries(counts).map(([k, v]) => k + ' ×' + v).join('   ·   ');
  box(ctx, 60, 420, 1160, 42, 'rgba(8,12,22,0.88)', '#3d5478', 10);
  text(ctx,
    '▭ Your deck (' + run.deck.length + '):  '
      + (strip.length > 118 ? strip.slice(0, 118) + '…' : strip),
    640, 442, 14.5, INK, 'center');
}

// ---------------------------------------------------------------------------
// Reward, shop, rest, event, end, title screens
// ---------------------------------------------------------------------------

function drawReward(ctx, run, hits) {
  const reward = run.reward;
  text(ctx, '✦ VICTORY — spoils of the room ✦', 640, 86, 30, AMBER, 'center', true);
  const summary = 'You found ¤ ' + reward.gold + ' gold'
    + (reward.relic
      ? ', the relic ' + RELICS[reward.relic].name + ' (' + RELICS[reward.relic].text + ')'
      : '')
    + (reward.potion ? ' and a ' + POTIONS[reward.potion].name + ' for your belt' : '')
    + '.  Add one card to your deck (' + run.deck.length + ' cards):';
  text(ctx, summary, 640, 112, 16, INK, 'center');
  reward.choices.forEach((inst, i) => {
    const rect = drawCard(ctx, inst, 322 + i * 232, 140, 196, 252, { key: String(i + 1) });
    hits.push({ ...rect, action: 'rewardCard', idx: i });
  });
  button(ctx, hits, 545, 418, 190, 44, 'Skip card →', 'skipReward', '#3d5478', 17);
}

function drawShop(ctx, run, hits) {
  const shop = run.shop;
  text(ctx, '¤ THE SUNKEN STALL — you have ¤ ' + run.gold, 640, 74, 28, '#e8c34a', 'center', true);

  shop.cards.forEach((item, i) => {
    const x = 120 + i * 212;
    if (item.sold) {
      box(ctx, x, 120, 180, 236, '#26314a', DIM, 11);
      text(ctx, 'SOLD', x + 90, 238, 24, DIM, 'center', true);
    } else {
      const rect = drawCard(ctx, item.card, x, 120, 180, 236, { key: String(i + 1) });
      hits.push({ ...rect, action: 'shopCard', idx: i });
    }
    text(ctx, '¤ ' + item.price, x + 90, 376, 19,
      run.gold >= item.price && !item.sold ? '#e8c34a' : RED, 'center', true);
  });

  // Relic shelf.
  const x = 968;
  box(ctx, x, 120, 196, 236, '#2a2140', '#8a6bd9', 11);
  text(ctx, 'RELIC', x + 98, 146, 15, DIM, 'center', true);
  if (shop.relic && !shop.relic.sold) {
    drawIcon(ctx, RELICS[shop.relic.id].icon, x + 98, 196, 30, AMBER);
    text(ctx, RELICS[shop.relic.id].name, x + 98, 244, 19, INK, 'center', true);
    wrap(ctx, RELICS[shop.relic.id].text, x + 98, 276, 170, 15, DIM);
    text(ctx, '¤ ' + shop.relic.price, x + 98, 376, 19,
      run.gold >= shop.relic.price ? '#e8c34a' : RED, 'center', true);
    hits.push({ x, y: 120, w: 196, h: 236, action: 'shopRelic' });
  } else {
    text(ctx, shop.relic ? 'SOLD' : '— none —', x + 98, 238, 22, DIM, 'center', true);
  }

  if (shop.potion) {
    const potion = POTIONS[shop.potion.id];
    const label = shop.potion.sold
      ? '⚗ ' + potion.name + ' — SOLD'
      : '⚗ ' + potion.name + ' (' + potion.text + ') — ¤ ' + shop.potion.price;
    button(ctx, hits, 120, 398, 520, 34, label, 'shopPotion',
      shop.potion.sold ? '#26314a' : '#2e4a3a', 14.5);
  }
  button(ctx, hits, 680, 398, 300, 34,
    shop.removed ? 'Card removed ✓' : 'Remove a card — ¤ ' + shop.removePrice,
    'shopRemove', '#3d5478', 15);
  button(ctx, hits, 490, 438, 300, 34, 'Leave shop → map', 'toMap', '#8c5a2e', 16);
  if (run.message) text(ctx, run.message, 640, 102, 16, RED, 'center', true);
}

function drawRest(ctx, run, hits) {
  text(ctx, '☾ A DRY LEDGE — rest site', 640, 92, 30, GREEN, 'center', true);
  drawKeeperFigure(ctx, 640, 215, 0.95, 190, false);
  const healAmount = 22 + (run.relics.includes('boots') ? 10 : 0);
  text(ctx,
    'The lantern burns low and steady. HP ' + run.hp + '/' + run.maxHp
      + ' · Deck ' + run.deck.length + ' cards',
    640, 322, 17, INK, 'center');
  button(ctx, hits, 290, 356, 320, 56, '☾ Rest — heal ' + healAmount + ' HP', 'restHeal', '#2e6b3a', 18);
  button(ctx, hits, 670, 356, 320, 56, '▲ Upgrade a random card', 'restUpgrade', '#5d3a7a', 18);
}

function drawEvent(ctx, run, hits) {
  const event = run.event;
  text(ctx, '? ' + event.title, 640, 104, 32, '#7a9be0', 'center', true);
  wrap(ctx, event.body, 640, 152, 760, 19, INK, 26);
  event.options.forEach((option, i) => {
    button(ctx, hits, 340, 226 + i * 84, 600, 62,
      (i + 1) + '. ' + option.label, 'event' + i, '#2e4a6b', 18);
  });
}

function drawEnd(ctx, run, hits, won) {
  drawKeeperFigure(ctx, 640, 190, 1.15, 190, false);
  text(ctx, won ? '★ THE VAULT IS LIT — YOU WIN!' : '☠ THE LANTERN GOES OUT',
    640, 86, 38, won ? AMBER : RED, 'center', true);
  text(ctx, won
    ? 'The First Keeper bows and hands you the master wick. The flood recedes, room by room.'
    : 'The water closes over the last light on floor ' + (run.floor + 1) + '. The vault keeps your cards.',
    640, 300, 18, INK, 'center');
  text(ctx,
    'Floors cleared: ' + (won ? 9 : run.floor)
      + '   ·   Enemies defeated: ' + run.kills
      + '   ·   Cards played: ' + run.cardsPlayed
      + '   ·   Final deck: ' + run.deck.length + ' cards'
      + '   ·   Gold: ¤ ' + run.gold
      + '   ·   Relics: ' + run.relics.length,
    640, 336, 17, DIM, 'center', true);
  const score = (won ? 1000 : 0)
    + run.floor * 100
    + run.kills * 25
    + run.gold
    + run.relics.length * 50
    + Math.max(0, run.hp) * 2;
  text(ctx,
    'Score ' + score + '   ·   Seed ' + run.seed + '  (replay it with ?seed=' + run.seed + ')',
    640, 362, 15, AMBER, 'center', true);
  button(ctx, hits, 490, 386, 300, 54, '↻ New run (R)', 'restart', '#8c5a2e', 19);
}

function drawTitle(ctx, run, hits) {
  drawKeeperFigure(ctx, 300, 230, 1.3, 190, false);
  text(ctx, 'EMBERVAULT', 760, 128, 64, AMBER, 'center', true);
  text(ctx, 'a roguelike deckbuilder of the flooded vault', 760, 172, 20, DIM, 'center');
  const lines = [
    '◆  Pick a path across 9 rooms — battle, elite, rest, shop, event, boss.',
    '▭  Build your deck: win cards, upgrade them, thin the weak ones out.',
    'ϟ  Spend 3 Energy a turn. Read enemy intents. Block, Burn, Weak, Vulnerable.',
    '⚗  Carry two potions (Q/W) — free actions that save runs. Elites drop relics.',
    '♛  24 cards, 10 relics, 10 foes. The First Keeper waits in the last room.',
  ];
  lines.forEach((line, i) => text(ctx, line, 760, 214 + i * 30, 17, INK, 'center'));
  button(ctx, hits, 610, 372, 300, 54, '▶  Begin the descent', 'start', '#8c3b2e', 21);
  text(ctx,
    'Mouse: click cards, enemies, rooms · Keys: 1–9 play card · Q/W potion · D deck · Space end turn · R restart',
    640, 458, 14.5, DIM, 'center');
}

// ---------------------------------------------------------------------------
// Deck viewer overlay
// ---------------------------------------------------------------------------

/**
 * Full deck list (D key or clicking the deck count): grouped by card,
 * sorted by cost then name, with rarity gems. Deckbuilding decisions
 * need the complete list, not the one-line strip on the map. Any click
 * closes it — the overlay registers a full-screen hit last, so it sits
 * on top of everything beneath.
 */
function drawDeckOverlay(ctx, run, hits) {
  ctx.fillStyle = 'rgba(5,8,16,0.82)';
  ctx.fillRect(0, 0, W, H);
  box(ctx, 190, 56, 900, 372, '#14213a', AMBER, 16);
  text(ctx, '▭ YOUR DECK — ' + run.deck.length + ' cards   (D or Esc to close)',
    640, 88, 22, AMBER, 'center', true);

  const grouped = new Map();
  for (const card of run.deck) {
    const key = card.id + (card.up ? '+' : '');
    grouped.set(key, { inst: card, n: (grouped.get(key)?.n || 0) + 1 });
  }
  const rows = [...grouped.values()].sort((a, z) =>
    cardDef(a.inst).cost - cardDef(z.inst).cost
    || cardDef(a.inst).name.localeCompare(cardDef(z.inst).name));

  rows.forEach(({ inst, n }, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 228 + col * 292;
    const y = 122 + row * 34;
    if (y > 408) return;
    const def = cardDef(inst);
    ctx.fillStyle = RARITY_COLOR[rarityOf(def.id)];
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 7);
    ctx.fill();
    text(ctx, def.cost + 'ϟ  ' + def.name + (n > 1 ? ' ×' + n : ''),
      x + 14, y, 15.5, INK, 'left', true);
    text(ctx, def.kind, x + 252, y, 12, DIM, 'right');
  });

  const potionNames = (run.potions || []).map((id) => POTIONS[id].name).join(', ') || 'none';
  const relicNames = run.relics.map((r) => RELICS[r].name).join(', ') || 'none';
  text(ctx, '⚗ Potions: ' + potionNames, 640, 446, 14.5, TEAL, 'center');
  text(ctx, '✦ Relics: ' + relicNames, 640, 466, 14.5, DIM, 'center');
  hits.push({ x: 0, y: 0, w: W, h: H, action: 'closeDeck' });
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Draw the current screen and return its hit-regions. Floating combat
 * text is drawn after the battle (so it floats over figures) and the
 * deck overlay last of all.
 */
export function render(ctx, run, ui = {}) {
  const hits = [];
  drawBackdrop(ctx, run);
  if (run.screen === 'title') {
    drawTitle(ctx, run, hits);
    return hits;
  }
  drawTopBar(ctx, run, hits, ui);
  switch (run.screen) {
    case 'battle': drawBattle(ctx, run, hits, ui); break;
    case 'map': drawMap(ctx, run, hits, ui); break;
    case 'reward': drawReward(ctx, run, hits); break;
    case 'shop': drawShop(ctx, run, hits); break;
    case 'rest': drawRest(ctx, run, hits); break;
    case 'event': drawEvent(ctx, run, hits); break;
    case 'victory': drawEnd(ctx, run, hits, true); break;
    case 'dead': drawEnd(ctx, run, hits, false); break;
    default: break;
  }
  if (run.battle) {
    for (const floater of run.battle.floaters) {
      const x = floater.target === 'player' ? 205 : (floater.target._x || 900);
      const isDamage = floater.text.startsWith('-') || floater.text.includes('-');
      text(ctx, floater.text, x, 176 - floater.t * 1.4, 24,
        isDamage ? RED : DIM, 'center', true);
    }
  }
  if (ui.deckView) drawDeckOverlay(ctx, run, hits);
  return hits;
}
