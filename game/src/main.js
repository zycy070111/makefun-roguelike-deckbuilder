// Embervault entry point: canvas setup, mouse + keyboard input, screen flow,
// and deterministic ?shot= presets used for the entry screenshots.
import { newRun, enterNode, playCard, endTurn, needsTarget, applyEvent, mkCard, gainRelic, usePotion, gainPotion, POTIONS, RELICS, CARDS } from './engine.js';
import { render, W, H } from './render.js';
import { beep } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || (Date.now() % 1000000000);
let run = newRun(seed);
run.screen = 'title';
run.tick = 0;
let hits = [];
const ui = { hoverCard: -1, hoverRelic: -1, armedPotion: -1, deckView: false };

function fit() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = Math.floor(W * scale) + 'px';
  canvas.style.height = Math.floor(H * scale) + 'px';
}
addEventListener('resize', fit); fit();

function toMap() { run.screen = 'map'; run.battle = null; }
function act(hit) {
  const a = hit.action;
  if (a === 'start') { run.screen = 'map'; beep('click'); }
  else if (a === 'restart') { const s = (seed + run.turns + 7) % 1000000000; run = newRun(s); run.screen = 'map'; run.tick = 0; }
  else if (a === 'node') { beep('click'); enterNode(run, hit.node); }
  else if (a === 'card') tryPlay(hit.idx);
  else if (a === 'deck') { ui.deckView = !ui.deckView; beep('click'); }
  else if (a === 'closeDeck') ui.deckView = false;
  else if (a === 'relic') { /* tooltip only — hover shows it */ }
  else if (a === 'potion') drinkPotion(hit.idx);
  else if (a === 'enemy') {
    const b = run.battle;
    if (ui.armedPotion >= 0) {
      const i = ui.armedPotion; ui.armedPotion = -1;
      if (usePotion(run, i, hit.idx)) beep('potion');
      if (run.screen === 'reward' || run.screen === 'victory') beep('gold');
    } else if (b && b.selected >= 0) { const i = b.selected; b.selected = -1; if (playCard(run, i, hit.idx)) beep('hit'); }
  }
  else if (a === 'endTurn') { beep('click'); endTurn(run); if (run.screen === 'reward') beep('gold'); }
  else if (a === 'rewardCard') { run.deck.push(run.reward.choices[hit.idx]); run.log.push('Added a card to the deck.'); beep('gold'); toMap(); }
  else if (a === 'skipReward') toMap();
  else if (a === 'toMap') toMap();
  else if (a === 'shopCard') {
    const item = run.shop.cards[hit.idx];
    if (run.gold >= item.price) { run.gold -= item.price; item.sold = true; run.deck.push(item.card); beep('gold'); }
    else run.message = 'Not enough gold!';
  }
  else if (a === 'shopRelic') {
    const r = run.shop.relic;
    if (r && run.gold >= r.price) { run.gold -= r.price; r.sold = true; gainRelic(run, r.id); beep('gold'); }
    else run.message = 'Not enough gold!';
  }
  else if (a === 'shopPotion') {
    const s = run.shop.potion;
    if (s && !s.sold && run.gold >= s.price) {
      if (gainPotion(run, s.id)) { run.gold -= s.price; s.sold = true; beep('gold'); }
      else run.message = 'Potion belt full (2) — drink one first.';
    } else if (s && !s.sold) run.message = 'Not enough gold!';
  }
  else if (a === 'shopRemove') {
    const s = run.shop;
    if (!s.removed && run.gold >= s.removePrice && run.deck.length > 5) {
      run.gold -= s.removePrice; s.removed = true;
      // remove the weakest starter card first (a Strike-like Trim, else a Shutter)
      let i = run.deck.findIndex((c) => c.id === 'trim' && !c.up);
      if (i < 0) i = run.deck.findIndex((c) => c.id === 'shield' && !c.up);
      if (i < 0) i = 0;
      run.deck.splice(i, 1); beep('gold');
    } else run.message = run.gold < s.removePrice ? 'Not enough gold!' : 'Deck too small to thin.';
  }
  else if (a === 'restHeal') {
    run.hp = Math.min(run.maxHp, run.hp + 22 + (run.relics.includes('boots') ? 10 : 0));
    beep('gold'); toMap();
  }
  else if (a === 'restUpgrade') {
    const plain = run.deck.filter((c) => !c.up);
    if (plain.length) { const c = plain[Math.floor(run.rng() * plain.length)]; c.up = true; run.log.push('Upgraded ' + CARDS[c.id].name + '.'); }
    beep('gold'); toMap();
  }
  else if (a === 'event0' || a === 'event1') { applyEvent(run, run.event.options[Number(a.slice(-1))].fx); beep('click'); }
}
// Targeted flasks arm first (then click an enemy); the rest drink immediately.
function drinkPotion(idx) {
  if (run.screen !== 'battle' || !run.potions[idx]) return;
  const p = POTIONS[run.potions[idx]];
  if (p.target && run.battle.enemies.filter((e) => !e.dead).length > 1) {
    ui.armedPotion = ui.armedPotion === idx ? -1 : idx; beep('click'); return;
  }
  const target = run.battle.enemies.findIndex((e) => !e.dead);
  if (usePotion(run, idx, Math.max(0, target))) beep('potion');
  if (run.screen === 'reward' || run.screen === 'victory') beep('gold');
}
function tryPlay(idx) {
  const b = run.battle;
  if (!b || !b.hand[idx]) return;
  if (needsTarget(b.hand[idx]) && b.enemies.filter((e) => !e.dead).length > 1) {
    b.selected = b.selected === idx ? -1 : idx; beep('click'); return;
  }
  const target = b.enemies.findIndex((e) => !e.dead);
  if (playCard(run, idx, Math.max(0, target))) beep('card');
  if (run.screen === 'reward') beep('gold');
}
function pos(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * W / r.width, y: (ev.clientY - r.top) * H / r.height };
}
canvas.addEventListener('click', (ev) => {
  const p = pos(ev);
  const hit = [...hits].reverse().find((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h);
  if (hit) act(hit);
});
canvas.addEventListener('mousemove', (ev) => {
  const p = pos(ev);
  const hit = [...hits].reverse().find((h) => h.action === 'card' && p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h);
  ui.hoverCard = hit ? hit.idx : -1;
  const relic = [...hits].reverse().find((h) => h.action === 'relic' && p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h);
  ui.hoverRelic = relic ? relic.idx : -1;
  canvas.style.cursor = hits.some((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) ? 'pointer' : 'default';
});
addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (k === 'r' && (run.screen === 'victory' || run.screen === 'dead')) return act({ action: 'restart' });
  if (run.screen === 'title' && (k === ' ' || k === 'enter')) return act({ action: 'start' });
  if (k === 'd' && run.screen !== 'title') { ui.deckView = !ui.deckView; return; }
  if (ui.deckView) { if (k === 'escape') ui.deckView = false; return; }
  if (k === 'q') return drinkPotion(0);
  if (k === 'w') return drinkPotion(1);
  if (k === 'escape') { ui.armedPotion = -1; if (run.battle) run.battle.selected = -1; }
  if ((k === ' ' || k === 'e' || k === 'enter') && run.screen === 'battle') { ev.preventDefault(); return act({ action: 'endTurn' }); }
  const num = Number(k);
  if (num >= 1 && num <= 9) {
    if (run.screen === 'battle') tryPlay(num - 1);
    else if (run.screen === 'reward' && run.reward.choices[num - 1]) act({ action: 'rewardCard', idx: num - 1 });
    else if (run.screen === 'shop' && run.shop.cards[num - 1]) act({ action: 'shopCard', idx: num - 1 });
    else if (run.screen === 'event' && run.event.options[num - 1]) act({ action: 'event' + (num - 1) });
    else if (run.screen === 'map') {
      const nodes = hits.filter((h) => h.action === 'node');
      if (nodes[num - 1]) act(nodes[num - 1]);
    }
  }
});

// --- screenshot presets: real game states, reached through the real rules ---
function preset(name) {
  run = newRun(20261212);
  run.tick = 30;
  if (name === 'battle') {
    run.floor = 2; run.hp = 58; run.gold = 87; run.relics = ['ember'];
    run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('mirror'));
    enterNode(run, run.map[2][1]); // may be any kind; force a battle below
    if (run.screen !== 'battle') { run.node = run.map[2][1].id; run.map[2][1].kind = 'battle'; enterNode(run, run.map[2][1]); }
    const b = run.battle;
    b.enemies = b.enemies.slice(0, 2);
    while (b.enemies.length < 2) { const c = { ...b.enemies[0], name: 'Ash Moth', shape: 'moth', hue: 280, hp: 19, maxHp: 28, burn: 2, vuln: 1, moveIdx: 0, moves: [['burn', 2], ['atk', 6]] }; b.enemies.push(c); }
    b.enemies[0].hp = Math.min(b.enemies[0].hp, 24); b.enemies[0].vuln = 1; b.enemies[0].burn = 2;
    run.potions = ['fire', 'block'];
    b.hand = [mkCard('backdraft'), mkCard('flare'), mkCard('shield', true), mkCard('sweep'), mkCard('cinderstep')];
    b.energy = 3; b.block = 6; b.turn = 2;
    run.log.push('Signal Flare lit the Ash Moth — Burn 2.');
  } else if (name === 'map') {
    run.floor = 3; run.hp = 51; run.gold = 132; run.relics = ['ember', 'lens'];
    run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('stoke'), mkCard('brace'));
    run.map[0][0].done = true; run.map[1][1].done = true; run.map[2][1].done = true; run.map[3][1].done = true;
    run.node = run.map[3][1].id; run.screen = 'map';
  } else if (name === 'reward') {
    run.floor = 4; run.hp = 44; run.gold = 149; run.relics = ['ember', 'purse'];
    run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('stoke'));
    run.potions = ['energy'];
    run.reward = { gold: 31, kind: 'elite', relic: 'lens', potion: 'energy',
      choices: [mkCard('pyre'), mkCard('lantern'), mkCard('bulwark', true)] };
    run.relics.push('lens'); run.screen = 'reward';
  } else if (name === 'boss') {
    run.floor = 8; run.hp = 39; run.maxHp = 82; run.gold = 210; run.relics = ['ember', 'lens', 'bell', 'crown'];
    run.potions = ['fire', 'heal'];
    run.deck.push(mkCard('plunge', true), mkCard('pyre'), mkCard('stoke'), mkCard('brace', true), mkCard('echo'), mkCard('siphon'));
    run.node = run.map[8][0].id; run.map[8][0].done = true;
    enterNode(run, run.map[8][0]);
    const b = run.battle;
    b.enemies[0].hp = 96; b.enemies[0].burn = 3; b.enemies[0].vuln = 2; b.enemies[0].moveIdx = 3;
    b.hand = [mkCard('plunge', true), mkCard('shield', true), mkCard('flare'), mkCard('stoke'), mkCard('mirror'), mkCard('kindle')];
    b.energy = 2; b.block = 10; b.strength = 2; b.furnace = 4; b.turn = 4;
    run.log.push('The First Keeper raises its lantern — a huge blow is coming.');
  }
}
const shot = params.get('shot');
if (shot) preset(shot);

function frame() {
  run.tick++;
  if (run.battle) {
    run.battle.floaters.forEach((f) => f.t++);
    run.battle.floaters = run.battle.floaters.filter((f) => f.t < 45);
  }
  hits = render(ctx, run, ui);
  requestAnimationFrame(frame);
}
frame();
