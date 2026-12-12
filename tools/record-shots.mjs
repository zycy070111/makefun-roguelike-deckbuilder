// Records the game's own render() draw calls for each ?shot= preset state, so
// tools/rasterize-shots.py can rasterize them into screenshots/ without a browser.
// In a browser the identical states are at game/index.html?shot=battle etc.
import { writeFileSync } from 'node:fs';
import { newRun, enterNode, mkCard } from '../game/src/engine.js';
import { render } from '../game/src/render.js';

// Same presets as game/src/main.js (kept in sync; states built via real rules).
function preset(name) {
  const run = newRun(20261212);
  run.tick = 30;
  if (name === 'battle') {
    run.floor = 2; run.hp = 58; run.gold = 87; run.relics = ['ember'];
    run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('mirror'));
    enterNode(run, run.map[2][1]);
    if (run.screen !== 'battle') { run.node = run.map[2][1].id; run.map[2][1].kind = 'battle'; enterNode(run, run.map[2][1]); }
    const b = run.battle;
    b.enemies = b.enemies.slice(0, 2);
    while (b.enemies.length < 2) b.enemies.push({ ...b.enemies[0], name: 'Ash Moth', shape: 'moth', hue: 280, hp: 19, maxHp: 28, burn: 2, vuln: 1, moveIdx: 0, moves: [['burn', 2], ['atk', 6]] });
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
    run.reward = { gold: 31, kind: 'elite', relic: 'lens', potion: 'energy', choices: [mkCard('pyre'), mkCard('lantern'), mkCard('bulwark', true)] };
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
  return run;
}

function recorder() {
  const cmds = [];
  let path = [], cur = null;
  const ctx = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '16px Georgia, serif',
    textAlign: 'left', textBaseline: 'middle', globalAlpha: 1, lineCap: 'butt',
    beginPath() { path = []; cur = null; },
    moveTo(x, y) { cur = [x, y]; path.push([cur]); },
    lineTo(x, y) { if (!cur) return ctx.moveTo(x, y); cur = [x, y]; path[path.length - 1].push(cur); },
    quadraticCurveTo(cx, cy, x, y) {
      const [sx, sy] = cur;
      for (let i = 1; i <= 16; i++) { const t = i / 16, u = 1 - t;
        ctx.lineTo(u * u * sx + 2 * u * t * cx + t * t * x, u * u * sy + 2 * u * t * cy + t * t * y); }
    },
    arc(x, y, r, a0, a1) {
      let end = a1; while (end < a0) end += Math.PI * 2;
      if (end - a0 > Math.PI * 2) end = a0 + Math.PI * 2;
      const steps = Math.max(8, Math.ceil((end - a0) / 0.2));
      for (let i = 0; i <= steps; i++) { const a = a0 + (end - a0) * i / steps;
        const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
        if (i === 0 && !cur) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    },
    ellipse(x, y, rx, ry, rot, a0, a1) {
      let end = a1; while (end < a0) end += Math.PI * 2;
      if (end - a0 > Math.PI * 2) end = a0 + Math.PI * 2;
      const steps = 40;
      for (let i = 0; i <= steps; i++) { const a = a0 + (end - a0) * i / steps;
        const px = x + rx * Math.cos(a) * Math.cos(rot) - ry * Math.sin(a) * Math.sin(rot);
        const py = y + rx * Math.cos(a) * Math.sin(rot) + ry * Math.sin(a) * Math.cos(rot);
        if (i === 0 && !cur) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    },
    closePath() { if (path.length && path[path.length - 1].length) path[path.length - 1].push(path[path.length - 1][0]); },
    fill() { cmds.push({ op: 'fill', path, color: ctx.fillStyle, alpha: ctx.globalAlpha }); },
    stroke() { cmds.push({ op: 'stroke', path, color: ctx.strokeStyle, width: ctx.lineWidth, alpha: ctx.globalAlpha }); },
    fillRect(x, y, w, h) { cmds.push({ op: 'fill', path: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]], color: ctx.fillStyle, alpha: ctx.globalAlpha }); },
    strokeRect(x, y, w, h) { cmds.push({ op: 'stroke', path: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]], color: ctx.strokeStyle, width: ctx.lineWidth, alpha: ctx.globalAlpha }); },
    fillText(s, x, y) { cmds.push({ op: 'text', s: String(s), x, y, font: ctx.font, color: ctx.fillStyle, align: ctx.textAlign, alpha: ctx.globalAlpha }); },
    measureText(s) { const size = parseFloat(ctx.font.match(/([\d.]+)px/)[1]); return { width: String(s).length * size * 0.58 }; },
  };
  return { ctx, cmds };
}

const shots = [['1-battle', 'battle'], ['2-map', 'map'], ['3-reward', 'reward'], ['4-boss', 'boss']];
for (const [file, name] of shots) {
  const { ctx, cmds } = recorder();
  render(ctx, preset(name), {});
  writeFileSync(new URL('./' + file + '.json', import.meta.url), JSON.stringify(cmds));
  console.log(file, cmds.length, 'draw commands');
}
