// Embervault renderer: draws every screen to a 1280x480 canvas with plain 2D calls
// (fillRect / arc / lines / fillText only), so the same code renders in the browser
// and in the offline screenshot tool. Returns clickable hit-regions each frame.
import { CARDS, RELICS, POTIONS, cardDef, intentOf, reachable, rarityOf, incomingDamage, previewDamage } from './engine.js';

const RARITY_COLOR = { common: '#b8ab8c', uncommon: '#39d0c4', rare: '#ffb84d' };

export const W = 1280, H = 480;
const INK = '#f3e9d2', DIM = '#b8ab8c', AMBER = '#ffb84d', RED = '#ff6b5e', TEAL = '#39d0c4', GREEN = '#8be26b';
const KIND_COLOR = { attack: '#8c3b2e', skill: '#2e5d6b', power: '#5d3a7a' };
const NODE_META = {
  battle: ['⚔', 'Battle', '#c96f4a'], elite: ['♛', 'Elite', '#e04a6b'], rest: ['☾', 'Rest', '#6bbf73'],
  shop: ['¤', 'Shop', '#e8c34a'], event: ['?', 'Event', '#7a9be0'], boss: ['☠', 'BOSS', '#ff3b30'],
};

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - r); ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  ctx.lineTo(x + r, y + h); ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}
function box(ctx, x, y, w, h, fill, stroke, r = 10) {
  rr(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}
function text(ctx, s, x, y, size = 16, color = INK, align = 'left', bold = false) {
  ctx.fillStyle = color; ctx.font = (bold ? '700 ' : '') + size + 'px Georgia, serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y);
}
function wrap(ctx, s, x, y, maxW, size, color, lh = 17) {
  ctx.font = size + 'px Georgia, serif';
  const words = s.split(' '); let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + ' ' + w).width > maxW && line) { text(ctx, line, x, yy, size, color, 'center'); line = w; yy += lh; }
    else line = line ? line + ' ' + w : w;
  }
  if (line) text(ctx, line, x, yy, size, color, 'center');
  return yy;
}
function bg(ctx, run) {
  ctx.fillStyle = '#101826'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#16233a'; ctx.fillRect(0, 0, W, 300);
  ctx.fillStyle = '#1d2f4a'; ctx.fillRect(0, 300, W, 60);
  ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 360, W, 120);
  // vault arches + hanging lanterns + flood water
  ctx.strokeStyle = 'rgba(120,150,200,0.25)'; ctx.lineWidth = 10;
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(110 + i * 215, 330, 105, Math.PI, 0); ctx.stroke(); }
  for (let i = 0; i < 7; i++) {
    const x = 80 + i * 185, sway = Math.sin((run.tick || 0) / 40 + i) * 3;
    ctx.strokeStyle = 'rgba(200,180,140,0.45)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, 44); ctx.lineTo(x + sway, 54); ctx.stroke();
    ctx.fillStyle = 'rgba(255,184,77,0.13)'; ctx.beginPath(); ctx.arc(x + sway, 63, 15, 0, 7); ctx.fill();
    ctx.fillStyle = AMBER; ctx.beginPath(); ctx.arc(x + sway, 63, 5, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7a5a2e'; ctx.strokeRect(x + sway - 7, 54, 14, 17);
  }
  ctx.fillStyle = 'rgba(57,208,196,0.14)'; ctx.fillRect(0, 322, W, 38);
  ctx.strokeStyle = 'rgba(57,208,196,0.45)'; ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) { const x = (i * 117 + ((run.tick || 0) % 60)) % W; ctx.beginPath(); ctx.moveTo(x, 336 + (i % 3) * 8); ctx.lineTo(x + 42, 336 + (i % 3) * 8); ctx.stroke(); }
}
function topBar(ctx, run, hits, ui) {
  ctx.fillStyle = 'rgba(8,12,22,0.92)'; ctx.fillRect(0, 0, W, 44);
  ctx.strokeStyle = '#3d5478'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 44); ctx.lineTo(W, 44); ctx.stroke();
  text(ctx, '★ EMBERVAULT', 18, 23, 20, AMBER, 'left', true);
  text(ctx, '♥ ' + run.hp + '/' + run.maxHp, 250, 23, 18, run.hp <= 18 ? RED : INK, 'left', true);
  // hp bar
  box(ctx, 340, 15, 130, 15, '#33222a', '#6b4350', 7);
  box(ctx, 342, 17, Math.max(0, 126 * run.hp / run.maxHp), 11, run.hp <= 18 ? RED : '#e05260', null, 5);
  text(ctx, '¤ ' + run.gold + ' gold', 495, 23, 18, '#e8c34a', 'left', true);
  text(ctx, '▭ Deck: ' + run.deck.length + ' (D)', 612, 23, 17, INK, 'left', true);
  if (hits) hits.push({ x: 608, y: 4, w: 150, h: 38, action: 'deck' });
  text(ctx, 'Floor ' + Math.min(9, run.floor + 1) + ' / 9', 778, 23, 17, DIM, 'left', true);
  // potion belt summary (the clickable flasks live on the battle screen)
  for (let i = 0; i < 2; i++) {
    const x = 932 + i * 34, id = (run.potions || [])[i];
    ctx.fillStyle = id ? POTIONS[id].color : '#26314a';
    ctx.beginPath(); ctx.arc(x, 22, 13, 0, 7); ctx.fill();
    ctx.strokeStyle = id ? '#fff6e0' : '#3d5478'; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, id ? '⚗' : '·', x, 23, 14, '#fff', 'center', true);
  }
  run.relics.forEach((r, i) => {
    const x = 1018 + i * 30;
    if (x > 1252) return;
    ctx.fillStyle = ui && ui.hoverRelic === i ? '#4a5d84' : '#2a3d5c';
    ctx.beginPath(); ctx.arc(x, 22, 13, 0, 7); ctx.fill();
    ctx.strokeStyle = AMBER; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, RELICS[r].icon === 'coin' ? '¤' : RELICS[r].icon === 'key' ? '⚷' : '✦', x, 23, 13, AMBER, 'center', true);
    if (hits) hits.push({ x: x - 14, y: 6, w: 28, h: 32, action: 'relic', idx: i });
  });
  // hover tooltip: relic name + effect, or the potion names, under the bar
  if (ui && ui.hoverRelic >= 0 && run.relics[ui.hoverRelic]) {
    const r = RELICS[run.relics[ui.hoverRelic]];
    const label = r.name + ' — ' + r.text;
    ctx.font = '700 15px Georgia, serif';
    const tw = ctx.measureText(label).width + 28;
    box(ctx, W - tw - 14, 50, tw, 30, 'rgba(8,12,22,0.95)', AMBER, 9);
    text(ctx, label, W - tw / 2 - 14, 66, 15, INK, 'center', true);
  }
}
function icon(ctx, name, x, y, s, color) {
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 3;
  if (name === 'flame' || name === 'pyre') {
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x + s, y, x + s * 0.55, y + s * 0.8);
    ctx.quadraticCurveTo(x, y + s * 1.15, x - s * 0.55, y + s * 0.8); ctx.quadraticCurveTo(x - s, y, x, y - s); ctx.fill();
  } else if (name === 'shield' || name === 'wall') {
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.85, y - s * 0.55); ctx.lineTo(x + s * 0.85, y + s * 0.3);
    ctx.quadraticCurveTo(x + s * 0.8, y + s, x, y + s * 1.1); ctx.quadraticCurveTo(x - s * 0.8, y + s, x - s * 0.85, y + s * 0.3);
    ctx.lineTo(x - s * 0.85, y - s * 0.55); ctx.closePath(); ctx.fill();
  } else if (name === 'sword') {
    ctx.beginPath(); ctx.moveTo(x - s * 0.7, y + s); ctx.lineTo(x + s * 0.75, y - s * 0.95); ctx.lineTo(x + s, y - s * 0.7);
    ctx.lineTo(x - s * 0.35, y + s); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - s, y + s * 0.55); ctx.lineTo(x - s * 0.45, y + s); ctx.stroke();
  } else if (name === 'eye') {
    ctx.beginPath(); ctx.arc(x, y, s * 0.85, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, s * 0.38, 0, 7); ctx.fill();
  } else if (name === 'drop') {
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x + s * 0.85, y + s * 0.45, x, y + s);
    ctx.quadraticCurveTo(x - s * 0.85, y + s * 0.45, x, y - s); ctx.fill();
  } else if (name === 'wave') {
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(x + i * s * 0.62, y + (i % 2) * 4, s * 0.42, Math.PI, 0); ctx.stroke(); }
  } else if (name === 'heart') {
    ctx.beginPath(); ctx.moveTo(x, y + s); ctx.quadraticCurveTo(x - s * 1.25, y - s * 0.1, x - s * 0.55, y - s * 0.8);
    ctx.quadraticCurveTo(x, y - s * 1.05, x + s * 0.55, y - s * 0.8); ctx.quadraticCurveTo(x + s * 1.25, y - s * 0.1, x, y + s); ctx.fill();
  } else if (name === 'bell') {
    ctx.beginPath(); ctx.arc(x, y, s * 0.8, Math.PI, 0); ctx.lineTo(x + s, y + s * 0.75); ctx.lineTo(x - s, y + s * 0.75); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y + s, s * 0.22, 0, 7); ctx.fill();
  } else if (name === 'coin') { ctx.beginPath(); ctx.arc(x, y, s * 0.85, 0, 7); ctx.fill(); text(ctx, '¤', x, y + 1, s, '#5c4a12', 'center', true); }
  else if (name === 'mirror' || name === 'glyph') { ctx.beginPath(); ctx.arc(x, y - s * 0.25, s * 0.7, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y + s * 0.45); ctx.lineTo(x, y + s); ctx.stroke(); }
  else if (name === 'star' || name === 'twin' || name === 'arc' || name === 'veil' || name === 'up' || name === 'key') {
    text(ctx, { star: '✦', twin: '✦✦', arc: '◠', veil: '≋', up: '▲', key: '⚷' }[name], x, y, s * 1.5, color, 'center', true);
  } else { ctx.beginPath(); ctx.arc(x, y, s * 0.7, 0, 7); ctx.fill(); }
}
export function drawCard(ctx, inst, x, y, w, h, opts = {}) {
  const d = cardDef(inst);
  const lift = opts.selected ? -16 : opts.hover ? -8 : 0;
  y += lift;
  if (opts.selected) { ctx.fillStyle = 'rgba(255,184,77,0.35)'; rr(ctx, x - 5, y - 5, w + 10, h + 10, 14); ctx.fill(); }
  box(ctx, x, y, w, h, opts.dim ? '#4a4238' : '#f0dfba', opts.selected ? AMBER : '#8a6d3b', 11);
  box(ctx, x + 5, y + 5, w - 10, 30, KIND_COLOR[d.kind], null, 8);
  let nameSize = w > 130 ? 16 : 13;
  ctx.font = '700 ' + nameSize + 'px Georgia, serif';
  while (ctx.measureText(d.name).width > w - 52 && nameSize > 9) {
    nameSize -= 0.5; ctx.font = '700 ' + nameSize + 'px Georgia, serif';
  }
  text(ctx, d.name, x + w / 2 + 13, y + 21, nameSize, '#fff6e0', 'center', true);
  // energy cost orb
  ctx.fillStyle = opts.affordable === false ? '#7a4a42' : '#1d7a8c';
  ctx.beginPath(); ctx.arc(x + 17, y + 19, 15, 0, 7); ctx.fill();
  ctx.strokeStyle = '#d9f4f2'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, String(d.cost), x + 17, y + 20, 19, '#ffffff', 'center', true);
  // art window
  box(ctx, x + 10, y + 40, w - 20, h * 0.30, '#1d2f4a', '#8a6d3b', 7);
  icon(ctx, d.icon, x + w / 2, y + 40 + h * 0.15, Math.min(20, w * 0.15), AMBER);
  const rarity = rarityOf(d.id);
  ctx.fillStyle = RARITY_COLOR[rarity];
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y + 40 + h * 0.30 - 5); ctx.lineTo(x + w / 2 + 5, y + 43 + h * 0.30);
  ctx.lineTo(x + w / 2, y + 46 + h * 0.30); ctx.lineTo(x + w / 2 - 5, y + 43 + h * 0.30);
  ctx.closePath(); ctx.fill();
  text(ctx, d.kind.toUpperCase() + ' · ' + rarity.toUpperCase() + (d.exhaust ? ' · EXHAUST' : ''),
       x + w / 2, y + 55 + h * 0.30, 10.5, '#7a5a2e', 'center', true);
  if (w > 130) wrap(ctx, d.text, x + w / 2, y + 73 + h * 0.30, w - 18, 15, '#3a2c18', 15);
  else wrap(ctx, d.text, x + w / 2, y + 66 + h * 0.30, w - 16, 11.5, '#3a2c18', 13.5);
  if (opts.key) text(ctx, opts.key, x + w - 13, y + h - 12, 12, '#8a6d3b', 'center', true);
  return { x, y, w, h };
}
function hpBar(ctx, x, y, w, hp, max, block) {
  box(ctx, x, y, w, 17, '#2b1d24', '#7a4a55', 8);
  box(ctx, x + 2, y + 2, Math.max(0, (w - 4) * hp / max), 13, '#d94f5c', null, 6);
  text(ctx, hp + ' / ' + max, x + w / 2, y + 9, 13, '#ffffff', 'center', true);
  if (block > 0) {
    ctx.fillStyle = '#3a7ca5'; ctx.beginPath(); ctx.arc(x - 4, y + 8, 14, 0, 7); ctx.fill();
    ctx.strokeStyle = '#cfe9f7'; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, String(block), x - 4, y + 9, 14, '#fff', 'center', true);
  }
}
function keeperFigure(ctx, x, y, s, hue, boss) {
  // cloaked lantern-keeper (player) / First Keeper (boss), drawn from shapes
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + 92 * s, 52 * s, 12 * s, 0, 0, 7); ctx.fill();
  ctx.fillStyle = boss ? '#3a2c4a' : '#274b5c';
  ctx.beginPath(); ctx.moveTo(x, y - 78 * s);
  ctx.quadraticCurveTo(x + 52 * s, y - 40 * s, x + 46 * s, y + 90 * s);
  ctx.lineTo(x - 46 * s, y + 90 * s); ctx.quadraticCurveTo(x - 52 * s, y - 40 * s, x, y - 78 * s); ctx.fill();
  ctx.strokeStyle = boss ? '#8a6bd9' : TEAL; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#e8c9a0'; ctx.beginPath(); ctx.arc(x, y - 58 * s, 24 * s, 0, 7); ctx.fill();
  ctx.fillStyle = boss ? '#241a33' : '#17303d';
  ctx.beginPath(); ctx.arc(x, y - 66 * s, 27 * s, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillStyle = boss ? RED : '#20303d';
  ctx.beginPath(); ctx.arc(x - 9 * s, y - 58 * s, 3.4 * s, 0, 7); ctx.arc(x + 9 * s, y - 58 * s, 3.4 * s, 0, 7); ctx.fill();
  // scarf, belt with pouches, cloak trim
  ctx.fillStyle = boss ? '#8a6bd9' : '#c96f4a';
  ctx.beginPath(); ctx.ellipse(x, y - 32 * s, 27 * s, 10 * s, 0, 0, 7); ctx.fill();
  ctx.fillRect(x + 14 * s, y - 30 * s, 11 * s, 34 * s);
  ctx.fillStyle = '#8a6d3b'; ctx.fillRect(x - 40 * s, y + 26 * s, 80 * s, 9 * s);
  ctx.fillStyle = AMBER; ctx.fillRect(x - 7 * s, y + 25 * s, 14 * s, 11 * s);
  ctx.fillStyle = '#5c4a2e'; ctx.fillRect(x - 34 * s, y + 35 * s, 16 * s, 18 * s); ctx.fillRect(x + 20 * s, y + 35 * s, 16 * s, 18 * s);
  ctx.strokeStyle = boss ? '#8a6bd9' : TEAL; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x - 44 * s, y + 84 * s); ctx.lineTo(x + 44 * s, y + 84 * s); ctx.stroke();
  // lantern on a pole
  const lx = x + 58 * s, ly = y - 18 * s;
  ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 4 * s;
  ctx.beginPath(); ctx.moveTo(x + 30 * s, y + 40 * s); ctx.lineTo(lx, ly - 26 * s); ctx.stroke();
  ctx.fillStyle = 'rgba(255,184,77,0.28)'; ctx.beginPath(); ctx.arc(lx, ly, 34 * s, 0, 7); ctx.fill();
  ctx.strokeStyle = AMBER; ctx.lineWidth = 2.5; ctx.strokeRect(lx - 13 * s, ly - 17 * s, 26 * s, 34 * s);
  icon(ctx, 'flame', lx, ly, 11 * s, AMBER);
}
function enemyFigure(ctx, e, x, y, s) {
  const c = 'hsl(' + e.hue + ',55%,52%)', dark = 'hsl(' + e.hue + ',50%,30%)';
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + 78 * s, 54 * s, 11 * s, 0, 0, 7); ctx.fill();
  if (e.shape === 'keeper') { keeperFigure(ctx, x, y - 6, s * 1.18, e.hue, true); return; }
  ctx.fillStyle = c; ctx.strokeStyle = dark; ctx.lineWidth = 3;
  if (e.shape === 'mite' || e.shape === 'crab') {
    ctx.beginPath(); ctx.ellipse(x, y + 22 * s, 56 * s, 40 * s, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 5 * s; ctx.strokeStyle = dark;
    for (const dir of [-1, 1]) for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(x + dir * 42 * s, y + (18 + i * 16) * s);
      ctx.lineTo(x + dir * 78 * s, y + (44 + i * 15) * s); ctx.stroke();
    }
    if (e.shape === 'crab') for (const dir of [-1, 1]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + dir * 66 * s, y - 26 * s, 24 * s, 0, 7); ctx.fill(); ctx.stroke();
    }
  } else if (e.shape === 'eel') {
    ctx.lineWidth = 26 * s; ctx.strokeStyle = c; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 70 * s, y + 62 * s);
    ctx.quadraticCurveTo(x - 10 * s, y - 52 * s, x + 38 * s, y + 6 * s);
    ctx.quadraticCurveTo(x + 66 * s, y + 40 * s, x + 52 * s, y - 34 * s); ctx.stroke();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + 52 * s, y - 40 * s, 24 * s, 0, 7); ctx.fill();
  } else if (e.shape === 'moth') {
    for (const dir of [-1, 1]) {
      ctx.fillStyle = 'hsla(' + e.hue + ',60%,62%,0.85)';
      ctx.beginPath(); ctx.ellipse(x + dir * 52 * s, y - 8 * s, 52 * s, 30 * s, dir * -0.55, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + dir * 42 * s, y + 34 * s, 38 * s, 22 * s, dir * 0.5, 0, 7); ctx.fill();
    }
    ctx.fillStyle = dark; ctx.beginPath(); ctx.ellipse(x, y + 14 * s, 20 * s, 46 * s, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = dark; ctx.lineWidth = 3;
    for (const dir of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + dir * 8 * s, y - 30 * s); ctx.quadraticCurveTo(x + dir * 34 * s, y - 66 * s, x + dir * 48 * s, y - 58 * s); ctx.stroke(); }
  } else if (e.shape === 'shade') {
    ctx.fillStyle = 'hsla(' + e.hue + ',55%,45%,0.9)';
    ctx.beginPath(); ctx.moveTo(x, y - 72 * s);
    ctx.quadraticCurveTo(x + 50 * s, y - 30 * s, x + 42 * s, y + 66 * s);
    for (let i = 0; i < 5; i++) ctx.lineTo(x + (34 - i * 17) * s, y + (52 + (i % 2) * 22) * s);
    ctx.quadraticCurveTo(x - 50 * s, y - 30 * s, x, y - 72 * s); ctx.fill(); ctx.stroke();
  } else { // warden / golem: stone bell-body
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(x - 30 * s, y - 66 * s); ctx.lineTo(x + 30 * s, y - 66 * s);
    ctx.quadraticCurveTo(x + 58 * s, y + 10 * s, x + 62 * s, y + 66 * s);
    ctx.lineTo(x - 62 * s, y + 66 * s); ctx.quadraticCurveTo(x - 58 * s, y + 10 * s, x - 30 * s, y - 66 * s); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = dark; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x - 52 * s, y + 34 * s); ctx.lineTo(x + 52 * s, y + 34 * s); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y - 80 * s, 14 * s, 0, 7); ctx.stroke();
  }
  // eyes
  const ey = e.shape === 'eel' ? y - 44 * s : e.shape === 'mite' || e.shape === 'crab' ? y + 6 * s : y - 34 * s;
  const ex = e.shape === 'eel' ? x + 46 * s : x;
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(ex - 13 * s, ey, 5 * s, 0, 7); ctx.arc(ex + 13 * s, ey, 5 * s, 0, 7); ctx.fill();
  ctx.fillStyle = '#201408';
  ctx.beginPath(); ctx.arc(ex - 13 * s, ey, 2.4 * s, 0, 7); ctx.arc(ex + 13 * s, ey, 2.4 * s, 0, 7); ctx.fill();
}

function button(ctx, hits, x, y, w, h, label, action, fill = '#8c5a2e', size = 18) {
  box(ctx, x, y, w, h, fill, AMBER, 12);
  text(ctx, label, x + w / 2, y + h / 2 + 1, size, '#fff6e0', 'center', true);
  hits.push({ x, y, w, h, action });
}

function drawBattle(ctx, run, hits, ui) {
  const b = run.battle;
  text(ctx, b.kind === 'boss' ? '☠ THE FIRST KEEPER — final room' : b.kind === 'elite' ? '♛ Elite battle' : '⚔ Battle — floor ' + (run.floor + 1),
       640, 62, 17, DIM, 'center', true);
  // player
  keeperFigure(ctx, 205, 205, 1.05, 190, false);
  text(ctx, 'Lantern-Keeper (you)', 205, 118, 16, INK, 'center', true);
  hpBar(ctx, 125, 302, 165, run.hp, run.maxHp, b.block);
  const pstat = [];
  if (b.strength) pstat.push('▲ STR ' + b.strength);
  if (b.furnace) pstat.push('♨ Furnace ' + b.furnace);
  if (b.weak) pstat.push('▼ Weak ' + b.weak);
  if (run.relics.includes('crown') && !b.attackedThisTurn) pstat.push('♛ Crown +4 ready');
  if (pstat.length) text(ctx, pstat.join('   '), 248, 332, 14, AMBER, 'center', true);
  // incoming-damage warning: telegraphed total vs your Block, no mental arithmetic
  const incoming = incomingDamage(run);
  if (incoming > 0) {
    const through = Math.max(0, incoming - b.block);
    const label = through > 0
      ? '⚠ Incoming ' + incoming + ' · Block ' + b.block + ' → lose ' + through + ' HP'
      : '◆ Incoming ' + incoming + ' · Block ' + b.block + ' → fully blocked';
    ctx.font = '700 15px Georgia, serif';
    const tw = ctx.measureText(label).width + 28;
    box(ctx, 205 - tw / 2, 76, tw, 30, through > 0 ? 'rgba(92,35,32,0.92)' : 'rgba(30,70,60,0.92)',
        through > 0 ? RED : TEAL, 15);
    text(ctx, label, 205, 92, 15, '#fff', 'center', true);
  }
  // potion belt: two flasks, click or Q/W to drink (free action)
  (run.potions || []).forEach((id, i) => {
    const x = 14, y = 152 + i * 34, p = POTIONS[id];
    const armed = ui && ui.armedPotion === i;
    box(ctx, x, y - 13, 134, 26, armed ? '#5c4a12' : 'rgba(8,12,22,0.88)', armed ? AMBER : p.color, 13);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x + 16, y, 9, 0, 7); ctx.fill();
    text(ctx, (i === 0 ? 'Q ' : 'W ') + p.name, x + 30, y + 1, 12.5, INK, 'left', true);
    hits.push({ x, y: y - 13, w: 134, h: 26, action: 'potion', idx: i });
  });
  if (ui && ui.armedPotion >= 0 && run.potions[ui.armedPotion])
    text(ctx, 'Click an enemy to throw the ' + POTIONS[run.potions[ui.armedPotion]].name + ' (Esc to cancel)',
         640, 352, 16, AMBER, 'center', true);
  // enemies
  const alive = b.enemies;
  alive.forEach((e, i) => {
    const n = alive.length;
    const x = n === 1 ? 900 : 720 + i * (360 / Math.max(1, n - 1)) * (n === 2 ? 1 : 0.92);
    const ex = n === 1 ? 900 : 700 + i * 215;
    const s = e.boss ? 1.25 : e.elite ? 1.12 : 0.98;
    e._x = ex; e._y = 208;
    if (e.dead) { ctx.globalAlpha = 0.25; }
    enemyFigure(ctx, e, ex, 208, s);
    ctx.globalAlpha = 1;
    if (!e.dead) {
      const it = intentOf(e);
      const label = 'Intent: ' + it.label;
      ctx.font = '700 16px Georgia, serif';
      const tw = ctx.measureText(label).width + 26;
      box(ctx, ex - tw / 2, 92, tw, 30, it.type === 'atk' ? '#5c2320' : '#274b5c', it.type === 'atk' ? RED : TEAL, 15);
      text(ctx, label, ex, 108, 16, '#fff', 'center', true);
      text(ctx, e.name + (e.elite ? ' (elite)' : ''), ex, 138, 16, INK, 'center', true);
      hpBar(ctx, ex - 82, 302, 165, Math.max(0, e.hp), e.maxHp, e.block);
      const st = [];
      if (e.burn) st.push('♨ Burn ' + e.burn);
      if (e.vuln) st.push('◎ Vuln ' + e.vuln);
      if (e.weak) st.push('▼ Weak ' + e.weak);
      if (e.strength) st.push('▲ STR ' + e.strength);
      if (st.length) text(ctx, st.join('  '), ex, 332, 14, AMBER, 'center', true);
      // damage preview for the selected / hovered card, straight from the engine
      const focus = b.selected >= 0 ? b.selected : (ui ? ui.hoverCard : -1);
      if (focus >= 0 && b.hand[focus]) {
        const dmg = previewDamage(run, b.hand[focus], e);
        if (dmg > 0) {
          const lethal = dmg - e.block >= e.hp;
          const label = '→ ' + dmg + (lethal ? '  LETHAL' : ' dmg');
          ctx.font = '700 15px Georgia, serif';
          const tw = ctx.measureText(label).width + 22;
          box(ctx, ex - tw / 2, 160, tw, 27, lethal ? 'rgba(92,35,32,0.95)' : 'rgba(8,12,22,0.9)',
              lethal ? RED : AMBER, 13);
          text(ctx, label, ex, 174, 15, lethal ? '#ffd9d4' : AMBER, 'center', true);
        }
      }
      hits.push({ x: ex - 85, y: 130, w: 170, h: 185, action: 'enemy', idx: i });
    } else text(ctx, e.name + ' — defeated', ex, 300, 15, DIM, 'center');
  });
  // log line, top-left under the bar so it never collides with statuses or cards
  text(ctx, run.log[run.log.length - 1] || '', 18, 57, 13.5, DIM, 'left');
  if (run.message) text(ctx, run.message, 640, 352, 16, RED, 'center', true);
  if (b.selected >= 0 && b.hand[b.selected]) {
    const d = cardDef(b.hand[b.selected]);
    text(ctx, 'Selected: ' + d.name + ' — click an enemy to play it (Esc to cancel)', 640, 352, 16, AMBER, 'center', true);
  }
  // bottom: draw pile, energy, hand, discard, end turn
  box(ctx, 22, 386, 74, 82, '#274b5c', TEAL, 9);
  text(ctx, '▭', 59, 414, 30, INK, 'center');
  text(ctx, 'Draw ' + b.drawPile.length, 59, 446, 14, INK, 'center', true);
  text(ctx, 'DECK ' + run.deck.length, 59, 374, 13, DIM, 'center', true);
  // energy counter
  ctx.fillStyle = '#1d7a8c'; ctx.beginPath(); ctx.arc(150, 420, 40, 0, 7); ctx.fill();
  ctx.strokeStyle = '#d9f4f2'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(150, 420, 31, 0, 7); ctx.fill();
  text(ctx, b.energy + '/' + b.maxEnergy, 150, 416, 24, '#fff', 'center', true);
  text(ctx, 'ENERGY', 150, 440, 11, '#d9f4f2', 'center', true);
  for (let i = 0; i < b.maxEnergy; i++) {
    ctx.fillStyle = i < b.energy ? AMBER : '#3d5478';
    ctx.beginPath(); ctx.arc(128 + i * 22, 372, 7, 0, 7); ctx.fill();
  }
  // hand
  const n = b.hand.length, cw = 124, gap = n > 6 ? 92 : 132;
  const totalW = gap * (n - 1) + cw, startX = 640 - totalW / 2 + 30;
  b.hand.forEach((inst, i) => {
    const d = cardDef(inst);
    const rect = drawCard(ctx, inst, startX + i * gap, 340, cw, 136,
      { selected: b.selected === i, hover: ui.hoverCard === i, affordable: d.cost <= b.energy, key: String(i + 1) });
    hits.push({ ...rect, action: 'card', idx: i });
  });
  if (!n) text(ctx, 'Hand empty — end your turn (Space)', 670, 408, 17, DIM, 'center');
  box(ctx, 1062, 386, 74, 82, '#4a4238', DIM, 9);
  text(ctx, '▭', 1099, 414, 30, DIM, 'center');
  text(ctx, 'Discard ' + b.discard.length, 1099, 446, 14, INK, 'center', true);
  button(ctx, hits, 1150, 392, 112, 62, 'End Turn ↵', 'endTurn', '#8c3b2e', 17);
  text(ctx, 'Turn ' + b.turn, 1206, 374, 14, DIM, 'center', true);
}

function nodePos(n) { return { x: 92 + n.col * 137, y: n.col === 0 || n.col === 8 ? 238 : 148 + n.row * 92 }; }
function drawMap(ctx, run, hits, ui) {
  text(ctx, '◆  THE FLOODED VAULT — choose your next room', 640, 80, 24, AMBER, 'center', true);
  text(ctx, 'Every path ends at the First Keeper. Battles earn cards, elites earn relics, rest heals or upgrades.', 640, 104, 15, DIM, 'center');
  const can = reachable(run).map((n) => n.id);
  // paths
  for (const col of run.map) for (const n of col) {
    const p = nodePos(n);
    for (const nid of n.next) {
      const t = run.map.flat().find((m) => m.id === nid), q = nodePos(t);
      const active = can.includes(nid) && (run.node === n.id || !run.node);
      ctx.strokeStyle = active ? 'rgba(255,184,77,0.95)' : 'rgba(140,160,200,0.35)';
      ctx.lineWidth = active ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
  }
  for (const col of run.map) for (const n of col) {
    const p = nodePos(n), [glyph, label, color] = NODE_META[n.kind];
    const isCan = can.includes(n.id), isCur = run.node === n.id;
    const r = n.kind === 'boss' ? 40 : 31;
    if (isCan) { ctx.fillStyle = 'rgba(255,184,77,0.30)'; ctx.beginPath(); ctx.arc(p.x, p.y, r + 11 + Math.sin((run.tick || 0) / 12) * 3, 0, 7); ctx.fill(); }
    ctx.fillStyle = n.done && !isCur ? '#33415c' : color;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = isCur ? '#fff' : isCan ? AMBER : '#8fa3c4'; ctx.lineWidth = isCan || isCur ? 4 : 2; ctx.stroke();
    text(ctx, n.done && !isCur ? '✓' : glyph, p.x, p.y + 1, n.kind === 'boss' ? 30 : 24, '#fff', 'center', true);
    text(ctx, label, p.x, p.y + r + 15, 14, isCan ? AMBER : DIM, 'center', true);
    if (isCur) text(ctx, '▼ you are here', p.x, p.y - r - 16, 14, '#fff', 'center', true);
    if (isCan) {
      const keyNo = can.indexOf(n.id) + 1;
      ctx.fillStyle = '#101826'; ctx.beginPath(); ctx.arc(p.x + r - 2, p.y - r + 2, 11, 0, 7); ctx.fill();
      ctx.strokeStyle = AMBER; ctx.lineWidth = 1.5; ctx.stroke();
      text(ctx, String(keyNo), p.x + r - 2, p.y - r + 3, 13, AMBER, 'center', true);
      hits.push({ x: p.x - r - 6, y: p.y - r - 6, w: (r + 6) * 2, h: (r + 6) * 2, action: 'node', node: n });
    }
  }
  // deck strip
  const counts = {};
  run.deck.forEach((c) => { const nm = cardDef(c).name; counts[nm] = (counts[nm] || 0) + 1; });
  const strip = Object.entries(counts).map(([k, v]) => k + ' ×' + v).join('   ·   ');
  box(ctx, 60, 420, 1160, 42, 'rgba(8,12,22,0.88)', '#3d5478', 10);
  text(ctx, '▭ Your deck (' + run.deck.length + '):  ' + (strip.length > 118 ? strip.slice(0, 118) + '…' : strip), 640, 442, 14.5, INK, 'center');
}

function drawReward(ctx, run, hits) {
  const r = run.reward;
  text(ctx, '✦ VICTORY — spoils of the room ✦', 640, 86, 30, AMBER, 'center', true);
  text(ctx, 'You found ¤ ' + r.gold + ' gold' +
       (r.relic ? ', the relic ' + RELICS[r.relic].name + ' (' + RELICS[r.relic].text + ')' : '') +
       (r.potion ? ' and a ' + POTIONS[r.potion].name + ' for your belt' : '') +
       '.  Add one card to your deck (' + run.deck.length + ' cards):', 640, 112, 16, INK, 'center');
  r.choices.forEach((inst, i) => {
    const rect = drawCard(ctx, inst, 322 + i * 232, 140, 196, 252, { key: String(i + 1) });
    hits.push({ ...rect, action: 'rewardCard', idx: i });
  });
  button(ctx, hits, 545, 418, 190, 44, 'Skip card →', 'skipReward', '#3d5478', 17);
}
function drawShop(ctx, run, hits) {
  const s = run.shop;
  text(ctx, '¤ THE SUNKEN STALL — you have ¤ ' + run.gold, 640, 74, 28, '#e8c34a', 'center', true);
  s.cards.forEach((item, i) => {
    const x = 120 + i * 212;
    if (item.sold) { box(ctx, x, 120, 180, 236, '#26314a', DIM, 11); text(ctx, 'SOLD', x + 90, 238, 24, DIM, 'center', true); }
    else {
      const rect = drawCard(ctx, item.card, x, 120, 180, 236, { key: String(i + 1) });
      hits.push({ ...rect, action: 'shopCard', idx: i });
    }
    text(ctx, '¤ ' + item.price, x + 90, 376, 19, run.gold >= item.price && !item.sold ? '#e8c34a' : RED, 'center', true);
  });
  const x = 968;
  box(ctx, x, 120, 196, 236, '#2a2140', '#8a6bd9', 11);
  text(ctx, 'RELIC', x + 98, 146, 15, DIM, 'center', true);
  if (s.relic && !s.relic.sold) {
    icon(ctx, RELICS[s.relic.id].icon, x + 98, 196, 30, AMBER);
    text(ctx, RELICS[s.relic.id].name, x + 98, 244, 19, INK, 'center', true);
    wrap(ctx, RELICS[s.relic.id].text, x + 98, 276, 170, 15, DIM);
    text(ctx, '¤ ' + s.relic.price, x + 98, 376, 19, run.gold >= s.relic.price ? '#e8c34a' : RED, 'center', true);
    hits.push({ x, y: 120, w: 196, h: 236, action: 'shopRelic' });
  } else text(ctx, s.relic ? 'SOLD' : '— none —', x + 98, 238, 22, DIM, 'center', true);
  if (s.potion) {
    const p = POTIONS[s.potion.id];
    const label = s.potion.sold ? '⚗ ' + p.name + ' — SOLD'
      : '⚗ ' + p.name + ' (' + p.text + ') — ¤ ' + s.potion.price;
    button(ctx, hits, 120, 398, 520, 34, label, 'shopPotion',
           s.potion.sold ? '#26314a' : '#2e4a3a', 14.5);
  }
  button(ctx, hits, 680, 398, 300, 34,
         s.removed ? 'Card removed ✓' : 'Remove a card — ¤ ' + s.removePrice, 'shopRemove', '#3d5478', 15);
  button(ctx, hits, 490, 438, 300, 34, 'Leave shop → map', 'toMap', '#8c5a2e', 16);
  if (run.message) text(ctx, run.message, 640, 102, 16, RED, 'center', true);
}
function drawRest(ctx, run, hits) {
  text(ctx, '☾ A DRY LEDGE — rest site', 640, 92, 30, GREEN, 'center', true);
  keeperFigure(ctx, 640, 215, 0.95, 190, false);
  const heal = 22 + (run.relics.includes('boots') ? 10 : 0);
  text(ctx, 'The lantern burns low and steady. HP ' + run.hp + '/' + run.maxHp + ' · Deck ' + run.deck.length + ' cards', 640, 322, 17, INK, 'center');
  button(ctx, hits, 290, 356, 320, 56, '☾ Rest — heal ' + heal + ' HP', 'restHeal', '#2e6b3a', 18);
  button(ctx, hits, 670, 356, 320, 56, '▲ Upgrade a random card', 'restUpgrade', '#5d3a7a', 18);
}
function drawEvent(ctx, run, hits) {
  const e = run.event;
  text(ctx, '? ' + e.title, 640, 104, 32, '#7a9be0', 'center', true);
  wrap(ctx, e.body, 640, 152, 760, 19, INK, 26);
  e.options.forEach((o, i) => button(ctx, hits, 340, 226 + i * 84, 600, 62, (i + 1) + '. ' + o.label, 'event' + i, '#2e4a6b', 18));
}
function drawEnd(ctx, run, hits, won) {
  keeperFigure(ctx, 640, 190, 1.15, 190, false);
  text(ctx, won ? '★ THE VAULT IS LIT — YOU WIN!' : '☠ THE LANTERN GOES OUT', 640, 86, 38, won ? AMBER : RED, 'center', true);
  text(ctx, won ? 'The First Keeper bows and hands you the master wick. The flood recedes, room by room.'
                : 'The water closes over the last light on floor ' + (run.floor + 1) + '. The vault keeps your cards.',
       640, 300, 18, INK, 'center');
  text(ctx, 'Floors cleared: ' + (won ? 9 : run.floor) + '   ·   Enemies defeated: ' + run.kills +
       '   ·   Cards played: ' + run.cardsPlayed + '   ·   Final deck: ' + run.deck.length + ' cards' +
       '   ·   Gold: ¤ ' + run.gold + '   ·   Relics: ' + run.relics.length,
       640, 336, 17, DIM, 'center', true);
  const score = (won ? 1000 : 0) + run.floor * 100 + run.kills * 25 + run.gold +
                run.relics.length * 50 + Math.max(0, run.hp) * 2;
  text(ctx, 'Score ' + score + '   ·   Seed ' + run.seed + '  (replay it with ?seed=' + run.seed + ')',
       640, 362, 15, AMBER, 'center', true);
  button(ctx, hits, 490, 386, 300, 54, '↻ New run (R)', 'restart', '#8c5a2e', 19);
}
function drawTitle(ctx, run, hits) {
  keeperFigure(ctx, 300, 230, 1.3, 190, false);
  text(ctx, 'EMBERVAULT', 760, 128, 64, AMBER, 'center', true);
  text(ctx, 'a roguelike deckbuilder of the flooded vault', 760, 172, 20, DIM, 'center');
  const lines = [
    '◆  Pick a path across 9 rooms — battle, elite, rest, shop, event, boss.',
    '▭  Build your deck: win cards, upgrade them, thin the weak ones out.',
    'ϟ  Spend 3 Energy a turn. Read enemy intents. Block, Burn, Weak, Vulnerable.',
    '⚗  Carry two potions (Q/W) — free actions that save runs. Elites drop relics.',
    '♛  24 cards, 10 relics, 10 foes. The First Keeper waits in the last room.',
  ];
  lines.forEach((l, i) => text(ctx, l, 760, 214 + i * 30, 17, INK, 'center'));
  button(ctx, hits, 610, 372, 300, 54, '▶  Begin the descent', 'start', '#8c3b2e', 21);
  text(ctx, 'Mouse: click cards, enemies, rooms · Keys: 1–9 play card · Q/W potion · D deck · Space end turn · R restart', 640, 458, 14.5, DIM, 'center');
}

// Deck viewer overlay (D key or clicking the deck count): every card you own,
// grouped and sorted, with rarity gems — deckbuilding decisions need the full list,
// not the one-line strip on the map.
function drawDeckOverlay(ctx, run, hits) {
  ctx.fillStyle = 'rgba(5,8,16,0.82)'; ctx.fillRect(0, 0, W, H);
  box(ctx, 190, 56, 900, 372, '#14213a', AMBER, 16);
  text(ctx, '▭ YOUR DECK — ' + run.deck.length + ' cards   (D or Esc to close)', 640, 88, 22, AMBER, 'center', true);
  const counts = new Map();
  for (const c of run.deck) {
    const key = c.id + (c.up ? '+' : '');
    counts.set(key, { inst: c, n: (counts.get(key)?.n || 0) + 1 });
  }
  const rows = [...counts.values()].sort((a, z) =>
    cardDef(a.inst).cost - cardDef(z.inst).cost || cardDef(a.inst).name.localeCompare(cardDef(z.inst).name));
  rows.forEach(({ inst, n }, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 228 + col * 292, y = 122 + row * 34;
    if (y > 408) return;
    const d = cardDef(inst);
    ctx.fillStyle = RARITY_COLOR[rarityOf(d.id)];
    ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
    text(ctx, d.cost + 'ϟ  ' + d.name + (n > 1 ? ' ×' + n : ''), x + 14, y, 15.5, INK, 'left', true);
    text(ctx, d.kind, x + 252, y, 12, DIM, 'right');
  });
  const potions = (run.potions || []).map((id) => POTIONS[id].name).join(', ') || 'none';
  const relics = run.relics.map((r) => RELICS[r].name).join(', ') || 'none';
  text(ctx, '⚗ Potions: ' + potions, 640, 446, 14.5, TEAL, 'center');
  text(ctx, '✦ Relics: ' + relics, 640, 466, 14.5, DIM, 'center');
  hits.push({ x: 0, y: 0, w: W, h: H, action: 'closeDeck' });
}

export function render(ctx, run, ui = {}) {
  const hits = [];
  bg(ctx, run);
  if (run.screen === 'title') { drawTitle(ctx, run, hits); return hits; }
  topBar(ctx, run, hits, ui);
  if (run.screen === 'battle') drawBattle(ctx, run, hits, ui);
  else if (run.screen === 'map') drawMap(ctx, run, hits, ui);
  else if (run.screen === 'reward') drawReward(ctx, run, hits);
  else if (run.screen === 'shop') drawShop(ctx, run, hits);
  else if (run.screen === 'rest') drawRest(ctx, run, hits);
  else if (run.screen === 'event') drawEvent(ctx, run, hits);
  else if (run.screen === 'victory') drawEnd(ctx, run, hits, true);
  else if (run.screen === 'dead') drawEnd(ctx, run, hits, false);
  // floating combat text
  if (run.battle) for (const f of run.battle.floaters) {
    const x = f.target === 'player' ? 205 : (f.target._x || 900);
    text(ctx, f.text, x, 176 - f.t * 1.4, 24, f.text.startsWith('-') || f.text.includes('-') ? RED : DIM, 'center', true);
  }
  if (ui.deckView) drawDeckOverlay(ctx, run, hits);
  return hits;
}
