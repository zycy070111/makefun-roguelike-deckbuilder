// Records the game's own render() draw calls for each ?shot= preset
// state, so tools/rasterize-shots.py can rasterize them into
// screenshots/ without a browser. In a browser the identical states are
// at game/index.html?shot=battle|map|reward|boss.
//
// How it works: render.js only uses a small, fixed slice of the canvas
// 2D API (paths, arcs, ellipses, rects, text). This tool hands it a
// recording stub instead of a real context: every path is flattened to
// a polyline (curves and arcs are sampled), and each fill/stroke/text
// becomes one JSON command with the style that was current at the time.
// The Python rasterizer then replays those commands with PIL.
//
// Because the presets are built through the real engine rules with a
// pinned seed and tick, re-recording after a rules change shows exactly
// what changed — and nothing changes when the rules do not.

import { writeFileSync } from 'node:fs';
import { newRun, enterNode, mkCard } from '../game/src/engine.js';
import { render } from '../game/src/render.js';

// ---------------------------------------------------------------------------
// Preset states (mirror game/src/main.js; keep the two in sync)
// ---------------------------------------------------------------------------

function presetBattle(run) {
  run.floor = 2;
  run.hp = 58;
  run.gold = 87;
  run.relics = ['ember'];
  run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('mirror'));
  enterNode(run, run.map[2][1]);
  if (run.screen !== 'battle') {
    run.node = run.map[2][1].id;
    run.map[2][1].kind = 'battle';
    enterNode(run, run.map[2][1]);
  }
  const battle = run.battle;
  battle.enemies = battle.enemies.slice(0, 2);
  while (battle.enemies.length < 2) {
    battle.enemies.push({
      ...battle.enemies[0],
      name: 'Ash Moth', shape: 'moth', hue: 280,
      hp: 19, maxHp: 28, burn: 2, vuln: 1,
      moveIdx: 0, moves: [['burn', 2], ['atk', 6]],
    });
  }
  battle.enemies[0].hp = Math.min(battle.enemies[0].hp, 24);
  battle.enemies[0].vuln = 1;
  battle.enemies[0].burn = 2;
  run.potions = ['fire', 'block'];
  battle.hand = [
    mkCard('backdraft'), mkCard('flare'), mkCard('shield', true),
    mkCard('sweep'), mkCard('cinderstep'),
  ];
  battle.energy = 3;
  battle.block = 6;
  battle.turn = 2;
  run.log.push('Signal Flare lit the Ash Moth — Burn 2.');
}

function presetMap(run) {
  run.floor = 3;
  run.hp = 51;
  run.gold = 132;
  run.relics = ['ember', 'lens'];
  run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('stoke'), mkCard('brace'));
  run.map[0][0].done = true;
  run.map[1][1].done = true;
  run.map[2][1].done = true;
  run.map[3][1].done = true;
  run.node = run.map[3][1].id;
  run.screen = 'map';
}

function presetReward(run) {
  run.floor = 4;
  run.hp = 44;
  run.gold = 149;
  run.relics = ['ember', 'purse'];
  run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('stoke'));
  run.potions = ['energy'];
  run.reward = {
    gold: 31,
    kind: 'elite',
    relic: 'lens',
    potion: 'energy',
    choices: [mkCard('pyre'), mkCard('lantern'), mkCard('bulwark', true)],
  };
  run.relics.push('lens');
  run.screen = 'reward';
}

function presetBoss(run) {
  run.floor = 8;
  run.hp = 39;
  run.maxHp = 82;
  run.gold = 210;
  run.relics = ['ember', 'lens', 'bell', 'crown'];
  run.potions = ['fire', 'heal'];
  run.deck.push(
    mkCard('plunge', true), mkCard('pyre'), mkCard('stoke'),
    mkCard('brace', true), mkCard('echo'), mkCard('siphon'),
  );
  run.node = run.map[8][0].id;
  run.map[8][0].done = true;
  enterNode(run, run.map[8][0]);
  const battle = run.battle;
  battle.enemies[0].hp = 96;
  battle.enemies[0].burn = 3;
  battle.enemies[0].vuln = 2;
  battle.enemies[0].moveIdx = 3;
  battle.hand = [
    mkCard('plunge', true), mkCard('shield', true), mkCard('flare'),
    mkCard('stoke'), mkCard('mirror'), mkCard('kindle'),
  ];
  battle.energy = 2;
  battle.block = 10;
  battle.strength = 2;
  battle.furnace = 4;
  battle.turn = 4;
  run.log.push('The First Keeper raises its lantern — a huge blow is coming.');
}

function preset(name) {
  const run = newRun(20261212);
  run.tick = 30; // pin lantern sway / water / map pulse for stable frames
  if (name === 'battle') presetBattle(run);
  else if (name === 'map') presetMap(run);
  else if (name === 'reward') presetReward(run);
  else if (name === 'boss') presetBoss(run);
  return run;
}

// ---------------------------------------------------------------------------
// Recording canvas stub
// ---------------------------------------------------------------------------

/**
 * A stand-in 2D context that records instead of painting. Paths are
 * stored as a list of subpaths (each a list of [x, y] points); curves
 * are sampled into line segments at record time so the rasterizer only
 * needs polygons, polylines and text.
 */
function createRecorder() {
  const commands = [];
  let subpaths = [];
  let currentPoint = null;

  const ctx = {
    // Style state render.js reads/writes directly.
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '16px Georgia, serif',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    lineCap: 'butt',

    beginPath() {
      subpaths = [];
      currentPoint = null;
    },
    moveTo(x, y) {
      currentPoint = [x, y];
      subpaths.push([currentPoint]);
    },
    lineTo(x, y) {
      if (!currentPoint) return ctx.moveTo(x, y);
      currentPoint = [x, y];
      subpaths[subpaths.length - 1].push(currentPoint);
    },
    quadraticCurveTo(cx, cy, x, y) {
      const [sx, sy] = currentPoint;
      const STEPS = 16;
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS;
        const u = 1 - t;
        ctx.lineTo(
          u * u * sx + 2 * u * t * cx + t * t * x,
          u * u * sy + 2 * u * t * cy + t * t * y,
        );
      }
    },
    arc(x, y, r, startAngle, endAngle) {
      sampleArc((a) => [x + r * Math.cos(a), y + r * Math.sin(a)],
        startAngle, endAngle, 0.2);
    },
    ellipse(x, y, rx, ry, rotation, startAngle, endAngle) {
      const cosRot = Math.cos(rotation);
      const sinRot = Math.sin(rotation);
      sampleArc((a) => [
        x + rx * Math.cos(a) * cosRot - ry * Math.sin(a) * sinRot,
        y + rx * Math.cos(a) * sinRot + ry * Math.sin(a) * cosRot,
      ], startAngle, endAngle, null);
    },
    closePath() {
      const last = subpaths[subpaths.length - 1];
      if (last && last.length) last.push(last[0]);
    },

    fill() {
      commands.push({
        op: 'fill', path: subpaths, color: ctx.fillStyle, alpha: ctx.globalAlpha,
      });
    },
    stroke() {
      commands.push({
        op: 'stroke', path: subpaths, color: ctx.strokeStyle,
        width: ctx.lineWidth, alpha: ctx.globalAlpha,
      });
    },
    fillRect(x, y, w, h) {
      commands.push({
        op: 'fill',
        path: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]],
        color: ctx.fillStyle,
        alpha: ctx.globalAlpha,
      });
    },
    strokeRect(x, y, w, h) {
      commands.push({
        op: 'stroke',
        path: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]],
        color: ctx.strokeStyle,
        width: ctx.lineWidth,
        alpha: ctx.globalAlpha,
      });
    },
    fillText(s, x, y) {
      commands.push({
        op: 'text', s: String(s), x, y,
        font: ctx.font, color: ctx.fillStyle,
        align: ctx.textAlign, alpha: ctx.globalAlpha,
      });
    },
    measureText(s) {
      // Approximation is fine: it only sizes pills and shrinks card
      // names, and the rasterizer measures with a real font anyway.
      const size = parseFloat(ctx.font.match(/([\d.]+)px/)[1]);
      return { width: String(s).length * size * 0.58 };
    },
  };

  /**
   * Flatten an arc/ellipse sweep into line segments. Angles are
   * normalised the way canvas does (end wraps past start, sweep capped
   * at a full turn). `stepRadians` null means a fixed 40 segments.
   */
  function sampleArc(pointAt, startAngle, endAngle, stepRadians) {
    let end = endAngle;
    while (end < startAngle) end += Math.PI * 2;
    if (end - startAngle > Math.PI * 2) end = startAngle + Math.PI * 2;
    const steps = stepRadians
      ? Math.max(8, Math.ceil((end - startAngle) / stepRadians))
      : 40;
    for (let i = 0; i <= steps; i++) {
      const angle = startAngle + (end - startAngle) * i / steps;
      const [px, py] = pointAt(angle);
      if (i === 0 && !currentPoint) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }

  return { ctx, commands };
}

// ---------------------------------------------------------------------------
// Record the four entry screenshots
// ---------------------------------------------------------------------------

const SHOTS = [
  ['1-battle', 'battle'],
  ['2-map', 'map'],
  ['3-reward', 'reward'],
  ['4-boss', 'boss'],
];

for (const [file, name] of SHOTS) {
  const { ctx, commands } = createRecorder();
  render(ctx, preset(name), {});
  writeFileSync(new URL('./' + file + '.json', import.meta.url), JSON.stringify(commands));
  console.log(file, commands.length, 'draw commands');
}
