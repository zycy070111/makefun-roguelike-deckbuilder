// Embervault entry point (browser shell).
//
// Responsibilities, and only these:
//   * own the canvas and scale it to the window (fixed 1280x480 stage);
//   * translate mouse / keyboard input into engine calls via the
//     hit-regions render() returns each frame;
//   * play the matching sound cue for each action;
//   * provide deterministic ?shot= preset states for the entry
//     screenshots (the same states tools/record-shots.mjs records).
//
// All rules live in engine.js; all drawing lives in render.js. If a
// behaviour can be tested headlessly, it does not belong in this file.

import {
  newRun, enterNode, playCard, endTurn, needsTarget, applyEvent,
  mkCard, gainRelic, usePotion, gainPotion, POTIONS, CARDS,
} from './engine.js';
import { render, W, H } from './render.js';
import { beep } from './audio.js';

// --- stage setup -----------------------------------------------------------

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);

// ?seed= pins the run for replays and bug reports; otherwise the clock
// seeds a fresh descent. Either way the engine sees one integer.
const seed = Number(params.get('seed')) || (Date.now() % 1000000000);
let run = newRun(seed);
run.screen = 'title';
run.tick = 0;

let hits = [];
const ui = {
  hoverCard: -1,    // hand index under the mouse, for lift + preview
  hoverRelic: -1,   // relic icon under the mouse, for the tooltip
  armedPotion: -1,  // targeted flask waiting for an enemy click
  deckView: false,  // deck overlay open
};

/** Scale the fixed-size stage to fit the window, preserving aspect. */
function fitStage() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = Math.floor(W * scale) + 'px';
  canvas.style.height = Math.floor(H * scale) + 'px';
}
addEventListener('resize', fitStage);
fitStage();

// --- small state helpers ---------------------------------------------------

function backToMap() {
  run.screen = 'map';
  run.battle = null;
}

const livingCount = () => run.battle.enemies.filter((e) => !e.dead).length;
const firstLivingIndex = () => Math.max(0, run.battle.enemies.findIndex((e) => !e.dead));

/** Gold chime when an action just ended a battle in the player's favour. */
function chimeIfBattleWon() {
  if (run.screen === 'reward' || run.screen === 'victory') beep('gold');
}

// --- actions ---------------------------------------------------------------
// One dispatcher for every hit-region action render() can emit, plus the
// synthetic actions keyboard shortcuts fabricate ({action: 'endTurn'}).

function act(hit) {
  switch (hit.action) {
    case 'start':
      run.screen = 'map';
      beep('click');
      break;

    case 'restart': {
      // Derive the next seed from the old one so a replayed page still
      // deals a different vault each run.
      const nextSeed = (seed + run.turns + 7) % 1000000000;
      run = newRun(nextSeed);
      run.screen = 'map';
      run.tick = 0;
      break;
    }

    case 'node':
      beep('click');
      enterNode(run, hit.node);
      break;

    case 'card':
      tryPlayCard(hit.idx);
      break;

    case 'deck':
      ui.deckView = !ui.deckView;
      beep('click');
      break;

    case 'closeDeck':
      ui.deckView = false;
      break;

    case 'relic':
      // Tooltip only — hovering already shows name and effect.
      break;

    case 'potion':
      drinkPotion(hit.idx);
      break;

    case 'enemy': {
      const battle = run.battle;
      if (ui.armedPotion >= 0) {
        const beltIdx = ui.armedPotion;
        ui.armedPotion = -1;
        if (usePotion(run, beltIdx, hit.idx)) beep('potion');
        chimeIfBattleWon();
      } else if (battle && battle.selected >= 0) {
        const handIdx = battle.selected;
        battle.selected = -1;
        if (playCard(run, handIdx, hit.idx)) beep('hit');
      }
      break;
    }

    case 'endTurn':
      beep('click');
      endTurn(run);
      if (run.screen === 'reward') beep('gold');
      break;

    case 'rewardCard':
      run.deck.push(run.reward.choices[hit.idx]);
      run.log.push('Added a card to the deck.');
      beep('gold');
      backToMap();
      break;

    case 'skipReward':
    case 'toMap':
      backToMap();
      break;

    case 'shopCard': {
      const item = run.shop.cards[hit.idx];
      if (run.gold >= item.price) {
        run.gold -= item.price;
        item.sold = true;
        run.deck.push(item.card);
        beep('gold');
      } else {
        run.message = 'Not enough gold!';
      }
      break;
    }

    case 'shopRelic': {
      const item = run.shop.relic;
      if (item && run.gold >= item.price) {
        run.gold -= item.price;
        item.sold = true;
        gainRelic(run, item.id);
        beep('gold');
      } else {
        run.message = 'Not enough gold!';
      }
      break;
    }

    case 'shopPotion': {
      const item = run.shop.potion;
      if (item && !item.sold && run.gold >= item.price) {
        if (gainPotion(run, item.id)) {
          run.gold -= item.price;
          item.sold = true;
          beep('gold');
        } else {
          run.message = 'Potion belt full (2) — drink one first.';
        }
      } else if (item && !item.sold) {
        run.message = 'Not enough gold!';
      }
      break;
    }

    case 'shopRemove': {
      const shop = run.shop;
      if (!shop.removed && run.gold >= shop.removePrice && run.deck.length > 5) {
        run.gold -= shop.removePrice;
        shop.removed = true;
        // Thin the weakest starter first: an unupgraded Trim, else an
        // unupgraded Shutter, else whatever is on top of the deck list.
        let idx = run.deck.findIndex((c) => c.id === 'trim' && !c.up);
        if (idx < 0) idx = run.deck.findIndex((c) => c.id === 'shield' && !c.up);
        if (idx < 0) idx = 0;
        run.deck.splice(idx, 1);
        beep('gold');
      } else {
        run.message = run.gold < shop.removePrice
          ? 'Not enough gold!'
          : 'Deck too small to thin.';
      }
      break;
    }

    case 'restHeal':
      run.hp = Math.min(
        run.maxHp,
        run.hp + 22 + (run.relics.includes('boots') ? 10 : 0),
      );
      beep('gold');
      backToMap();
      break;

    case 'restUpgrade': {
      const plain = run.deck.filter((c) => !c.up);
      if (plain.length) {
        const chosen = plain[Math.floor(run.rng() * plain.length)];
        chosen.up = true;
        run.log.push('Upgraded ' + CARDS[chosen.id].name + '.');
      }
      beep('gold');
      backToMap();
      break;
    }

    case 'event0':
    case 'event1': {
      const option = run.event.options[Number(hit.action.slice(-1))];
      applyEvent(run, option.fx);
      beep('click');
      break;
    }

    default:
      break;
  }
}

/**
 * Drink a belt flask. Targeted flasks (Fire) arm first when there is a
 * real choice of target, then wait for an enemy click; everything else
 * — and Fire against a lone enemy — resolves immediately.
 */
function drinkPotion(idx) {
  if (run.screen !== 'battle' || !run.potions[idx]) return;
  const potion = POTIONS[run.potions[idx]];
  if (potion.target && livingCount() > 1) {
    ui.armedPotion = ui.armedPotion === idx ? -1 : idx;
    beep('click');
    return;
  }
  if (usePotion(run, idx, firstLivingIndex())) beep('potion');
  chimeIfBattleWon();
}

/**
 * Play a hand card, or select it first when it needs a target and more
 * than one enemy is alive (clicking the card again deselects).
 */
function tryPlayCard(idx) {
  const battle = run.battle;
  if (!battle || !battle.hand[idx]) return;
  if (needsTarget(battle.hand[idx]) && livingCount() > 1) {
    battle.selected = battle.selected === idx ? -1 : idx;
    beep('click');
    return;
  }
  if (playCard(run, idx, firstLivingIndex())) beep('card');
  if (run.screen === 'reward') beep('gold');
}

// --- mouse -----------------------------------------------------------------

/** Mouse event -> stage coordinates (the canvas is CSS-scaled). */
function stagePoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * W / rect.width,
    y: (ev.clientY - rect.top) * H / rect.height,
  };
}

const contains = (hit, point) =>
  point.x >= hit.x && point.x <= hit.x + hit.w
  && point.y >= hit.y && point.y <= hit.y + hit.h;

/** Topmost hit-region at a point (later regions were drawn later). */
function hitAt(point, action) {
  return [...hits].reverse().find(
    (h) => (!action || h.action === action) && contains(h, point),
  );
}

canvas.addEventListener('click', (ev) => {
  const hit = hitAt(stagePoint(ev));
  if (hit) act(hit);
});

canvas.addEventListener('mousemove', (ev) => {
  const point = stagePoint(ev);
  const cardHit = hitAt(point, 'card');
  ui.hoverCard = cardHit ? cardHit.idx : -1;
  const relicHit = hitAt(point, 'relic');
  ui.hoverRelic = relicHit ? relicHit.idx : -1;
  canvas.style.cursor = hits.some((h) => contains(h, point)) ? 'pointer' : 'default';
});

// --- keyboard --------------------------------------------------------------
// 1-9 is context-sensitive (play card / draft / buy / choose room or
// event option), Q/W drink potions, D toggles the deck viewer, Space/E
// ends the turn, Esc cancels a selection, R restarts after an ending.

addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();

  if (key === 'r' && (run.screen === 'victory' || run.screen === 'dead')) {
    return act({ action: 'restart' });
  }
  if (run.screen === 'title' && (key === ' ' || key === 'enter')) {
    return act({ action: 'start' });
  }
  if (key === 'd' && run.screen !== 'title') {
    ui.deckView = !ui.deckView;
    return;
  }
  if (ui.deckView) {
    if (key === 'escape') ui.deckView = false;
    return;
  }
  if (key === 'q') return drinkPotion(0);
  if (key === 'w') return drinkPotion(1);
  if (key === 'escape') {
    ui.armedPotion = -1;
    if (run.battle) run.battle.selected = -1;
  }
  if ((key === ' ' || key === 'e' || key === 'enter') && run.screen === 'battle') {
    ev.preventDefault();
    return act({ action: 'endTurn' });
  }

  const num = Number(key);
  if (num >= 1 && num <= 9) {
    if (run.screen === 'battle') {
      tryPlayCard(num - 1);
    } else if (run.screen === 'reward' && run.reward.choices[num - 1]) {
      act({ action: 'rewardCard', idx: num - 1 });
    } else if (run.screen === 'shop' && run.shop.cards[num - 1]) {
      act({ action: 'shopCard', idx: num - 1 });
    } else if (run.screen === 'event' && run.event.options[num - 1]) {
      act({ action: 'event' + (num - 1) });
    } else if (run.screen === 'map') {
      const nodes = hits.filter((h) => h.action === 'node');
      if (nodes[num - 1]) act(nodes[num - 1]);
    }
  }
});

// --- screenshot presets ----------------------------------------------------
// Real game states reached through the real rules, then dressed with a
// representative hand / HP / relics so each screenshot shows the systems
// it is meant to show. tools/record-shots.mjs mirrors these presets to
// record the same frames offline; keep the two in sync.

function presetBattle() {
  run.floor = 2;
  run.hp = 58;
  run.gold = 87;
  run.relics = ['ember'];
  run.deck.push(mkCard('twin'), mkCard('glare'), mkCard('mirror'));
  enterNode(run, run.map[2][1]); // may be any kind; force a battle below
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

function presetMap() {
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

function presetReward() {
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

function presetBoss() {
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

function applyPreset(name) {
  run = newRun(20261212);
  run.tick = 30;
  if (name === 'battle') presetBattle();
  else if (name === 'map') presetMap();
  else if (name === 'reward') presetReward();
  else if (name === 'boss') presetBoss();
}

const shot = params.get('shot');
if (shot) applyPreset(shot);

// --- frame loop ------------------------------------------------------------
// tick drives lantern sway / water / map pulse; floaters rise and expire
// after 45 frames. Rendering itself is stateless (see render.js).

function frame() {
  run.tick++;
  if (run.battle) {
    for (const floater of run.battle.floaters) floater.t++;
    run.battle.floaters = run.battle.floaters.filter((f) => f.t < 45);
  }
  hits = render(ctx, run, ui);
  requestAnimationFrame(frame);
}
frame();
