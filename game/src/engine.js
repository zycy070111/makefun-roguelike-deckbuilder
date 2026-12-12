// Embervault — pure rules engine (no DOM, no canvas, no timers).
//
// Premise: you are the last lantern-keeper descending a flooded vault.
// Light is Energy, cards are the tools of the trade, and every room on the
// branching map is a choice that can end the run. This module owns *all*
// game state transitions; render.js only draws what is here and main.js
// only forwards input. Keeping the rules DOM-free is what lets the same
// code run in the browser, in tools/simulate.mjs (greedy-bot balance
// check) and in tools/record-shots.mjs (offline screenshot recording).
//
// Determinism contract: a run is a pure function of its seed. Every random
// decision draws from run.rng (mulberry32) in a fixed order — map shape,
// enemy picks, shuffles, drafts, drops — so ?seed= replays exactly, the
// screenshot presets are stable, and balance simulations are comparable
// between builds. Do not add Math.random() here, and do not reorder rng
// calls casually: that silently changes every seeded run.
//
// Systems in this file, in reading order:
//   1. seeded RNG
//   2. card catalogue + rarity-weighted drafting
//   3. potion belt (two slots, free actions)
//   4. relic and enemy catalogues
//   5. run creation and the 9-column map generator
//   6. battle lifecycle: spawn, draw, turns, intents, damage preview
//   7. card / potion resolution and the enemy phase
//   8. rewards, shops, rest handled by caller, events

// ---------------------------------------------------------------------------
// 1. Seeded RNG
// ---------------------------------------------------------------------------

/**
 * mulberry32: a tiny 32-bit PRNG with good-enough distribution for a card
 * game and, crucially, identical output in every JS engine. The state is a
 * single integer advanced by a fixed odd increment; the output function
 * avalanches it with two imul/xorshift rounds.
 */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state |= 0;
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, bound) drawn from the run's stream. */
function randInt(run, bound) {
  return Math.floor(run.rng() * bound);
}

/** Pick one element of a non-empty array using the run's stream. */
function pickFrom(run, items) {
  return items[randInt(run, items.length)];
}

// ---------------------------------------------------------------------------
// 2. Card catalogue
// ---------------------------------------------------------------------------
// A card definition is data, not code: `kind` is attack | skill | power and
// every other key is an effect field interpreted by resolveCardEffects()
// below. `up` holds the upgraded overrides; cardDef() merges them.
// Rarity is optional on the definition — rarityOf() supplies defaults for
// the older part of the pool so drafting weights stay in one place.
//
// The pool is built around two engines: Burn (flare/kindle set it up,
// backdraft cashes it in) and Block (shutter/brace/soot build it,
// bulwark and warding convert it). Support cards (mirror, echo, lantern)
// keep hands moving; finishers (plunge, pyre, drown) close fights.

export const CARDS = {
  trim: {
    name: 'Trim the Wick', cost: 1, kind: 'attack', icon: 'flame',
    text: 'Deal 7 damage.', dmg: 7,
    up: { dmg: 10, text: 'Deal 10 damage.' },
  },
  shield: {
    name: 'Brass Shutter', cost: 1, kind: 'skill', icon: 'shield',
    text: 'Gain 7 Block.', block: 7,
    up: { block: 10, text: 'Gain 10 Block.' },
  },
  flare: {
    name: 'Signal Flare', cost: 1, kind: 'attack', icon: 'star',
    text: 'Deal 5. Apply 2 Burn.', dmg: 5, burn: 2,
    up: { dmg: 7, burn: 3, text: 'Deal 7. Apply 3 Burn.' },
  },
  oil: {
    name: 'Lamp Oil', cost: 0, kind: 'skill', icon: 'drop',
    text: 'Gain 1 Energy. Draw 1.', energy: 1, draw: 1, exhaust: true,
    up: { energy: 2, text: 'Gain 2 Energy. Draw 1. Exhaust.' },
  },
  sweep: {
    name: 'Sweeping Arc', cost: 1, kind: 'attack', icon: 'arc',
    text: 'Deal 5 to ALL enemies.', dmg: 5, all: true,
    up: { dmg: 8, text: 'Deal 8 to ALL enemies.' },
  },
  glare: {
    name: 'Blinding Glare', cost: 1, kind: 'skill', icon: 'eye',
    text: 'Apply 2 Weak and 1 Vulnerable.', weak: 2, vuln: 1,
    up: { weak: 3, vuln: 2, text: 'Apply 3 Weak and 2 Vulnerable.' },
  },
  brace: {
    name: 'Iron Brace', cost: 2, kind: 'skill', icon: 'wall',
    text: 'Gain 14 Block.', block: 14,
    up: { block: 18, text: 'Gain 18 Block.' },
  },
  twin: {
    name: 'Twin Sparks', cost: 1, kind: 'attack', icon: 'twin',
    text: 'Deal 4 damage twice.', dmg: 4, hits: 2,
    up: { dmg: 5, text: 'Deal 5 damage twice.' },
  },
  stoke: {
    name: 'Stoke the Fire', cost: 1, kind: 'power', icon: 'up',
    text: 'Gain 2 Strength.', strength: 2,
    up: { strength: 3, text: 'Gain 3 Strength.' },
  },
  mirror: {
    name: 'Cracked Mirror', cost: 1, kind: 'skill', icon: 'mirror',
    text: 'Draw 2 cards.', draw: 2,
    up: { draw: 3, text: 'Draw 3 cards.' },
  },
  plunge: {
    name: 'Plunge', cost: 2, kind: 'attack', icon: 'sword',
    text: 'Deal 16 damage.', dmg: 16,
    up: { dmg: 21, text: 'Deal 21 damage.' },
  },
  soot: {
    name: 'Soot Veil', cost: 1, kind: 'skill', icon: 'veil',
    text: 'Gain 5 Block. Apply 1 Weak to ALL.', block: 5, weakAll: 1,
    up: { block: 8, weakAll: 2, text: 'Gain 8 Block. Apply 2 Weak to ALL.' },
  },
  kindle: {
    name: 'Kindling', cost: 0, kind: 'attack', icon: 'flame',
    text: 'Deal 3. Apply 1 Burn.', dmg: 3, burn: 1,
    up: { dmg: 5, burn: 2, text: 'Deal 5. Apply 2 Burn.' },
  },
  heart: {
    name: 'Furnace Heart', cost: 2, kind: 'power', icon: 'heart',
    text: 'At turn start, gain 4 Block.', furnace: 4,
    up: { furnace: 6, text: 'At turn start, gain 6 Block.' },
  },
  drown: {
    name: 'Dousing Wave', cost: 2, kind: 'attack', icon: 'wave',
    text: 'Deal 9 to ALL. Apply 1 Vulnerable to ALL.', dmg: 9, all: true, vulnAll: 1,
    up: { dmg: 12, text: 'Deal 12 to ALL. Apply 1 Vulnerable to ALL.' },
  },
  pocket: {
    name: 'Deep Pockets', cost: 1, kind: 'skill', icon: 'coin',
    text: 'Gain 5 Block and 8 gold.', block: 5, gold: 8,
    up: { block: 8, gold: 14, text: 'Gain 8 Block and 14 gold.' },
  },
  echo: {
    name: 'Echoing Bell', cost: 1, kind: 'skill', icon: 'bell',
    text: 'Draw 1. Gain 1 Energy next turn.', draw: 1, nextEnergy: 1,
    up: { draw: 2, text: 'Draw 2. Gain 1 Energy next turn.' },
  },
  pyre: {
    name: 'Funeral Pyre', cost: 3, kind: 'attack', icon: 'pyre',
    text: 'Deal 24. Apply 4 Burn.', dmg: 24, burn: 4,
    up: { dmg: 30, burn: 6, text: 'Deal 30. Apply 6 Burn.' },
  },
  warding: {
    name: 'Warding Glyph', cost: 1, kind: 'skill', icon: 'glyph',
    text: 'Gain 4 Block. Draw 1 if you have Block.', block: 4, drawIfBlock: 1,
    up: { block: 7, text: 'Gain 7 Block. Draw 1 if you have Block.' },
  },
  siphon: {
    name: 'Siphon Wick', cost: 1, kind: 'attack', icon: 'drop',
    text: 'Deal 6. Heal 3 if it kills.', dmg: 6, healOnKill: 3,
    up: { dmg: 9, healOnKill: 5, text: 'Deal 9. Heal 5 if it kills.' },
  },
  // Payoff cards for the two engines above: backdraft rewards stacking
  // Burn before swinging; bulwark turns a defensive turn into a finisher.
  backdraft: {
    name: 'Backdraft', cost: 1, kind: 'attack', icon: 'arc', rarity: 'uncommon',
    text: 'Deal 4, +3 per Burn on it.', dmg: 4, dmgPerBurn: 3,
    up: { dmg: 6, dmgPerBurn: 4, text: 'Deal 6, +4 per Burn on it.' },
  },
  bulwark: {
    name: 'Bulwark Slam', cost: 2, kind: 'attack', icon: 'wall', rarity: 'uncommon',
    text: 'Deal damage equal to your Block.', dmgFromBlock: 1,
    up: { cost: 1, text: 'Deal damage equal to your Block.' },
  },
  lantern: {
    name: 'Glass Lantern', cost: 1, kind: 'skill', icon: 'star', rarity: 'rare',
    text: 'Gain 1 Energy. Draw 2. Exhaust.', energy: 1, draw: 2, exhaust: true,
    up: { energy: 2, text: 'Gain 2 Energy. Draw 2. Exhaust.' },
  },
  cinderstep: {
    name: 'Cinderstep', cost: 0, kind: 'skill', icon: 'veil', rarity: 'common',
    text: 'Gain 4 Block. Apply 1 Weak.', block: 4, weak: 1,
    up: { block: 6, weak: 2, text: 'Gain 6 Block. Apply 2 Weak.' },
  },
};

// Starters (trim/shield) never appear as rewards: drafting a fifth copy of
// a starter is never an interesting decision.
export const REWARD_POOL = Object.keys(CARDS).filter(
  (id) => id !== 'trim' && id !== 'shield',
);

// Rarity defaults for cards without an explicit rarity field. The big
// finishers are rare; build-around pieces are uncommon; the rest common.
const RARE_BY_DEFAULT = new Set(['pyre', 'heart', 'plunge', 'drown']);
const UNCOMMON_BY_DEFAULT = new Set(['stoke', 'echo', 'siphon', 'warding', 'glare', 'brace']);

export function rarityOf(id) {
  if (CARDS[id].rarity) return CARDS[id].rarity;
  if (RARE_BY_DEFAULT.has(id)) return 'rare';
  if (UNCOMMON_BY_DEFAULT.has(id)) return 'uncommon';
  return 'common';
}

/**
 * Draft `count` distinct reward cards, weighted by rarity
 * (common 6 / uncommon 3 / rare 1.5). Elite rewards triple the rare
 * weight, so beating an elite visibly improves the draft. Each offered
 * card also rolls for arriving pre-upgraded (18%, or 30% from elites).
 * Sampling is without replacement via a shrinking pool; rng order is
 * pick-then-upgrade-roll per slot, which seeded runs depend on.
 */
export function draftChoices(run, count, elite = false) {
  const weightOf = (id) => {
    const rarity = rarityOf(id);
    if (rarity === 'common') return 6;
    if (rarity === 'uncommon') return 3;
    return elite ? 4.5 : 1.5;
  };
  const remaining = [...REWARD_POOL];
  const offered = [];
  while (offered.length < count && remaining.length > 0) {
    let totalWeight = 0;
    for (const id of remaining) totalWeight += weightOf(id);
    let roll = run.rng() * totalWeight;
    let chosen = remaining[remaining.length - 1];
    for (const id of remaining) {
      roll -= weightOf(id);
      if (roll <= 0) { chosen = id; break; }
    }
    remaining.splice(remaining.indexOf(chosen), 1);
    offered.push(mkCard(chosen, run.rng() < (elite ? 0.3 : 0.18)));
  }
  return offered;
}

// ---------------------------------------------------------------------------
// 3. Potions
// ---------------------------------------------------------------------------
// One-shot flasks on a two-slot belt. Drinking is a free action — it never
// costs Energy — which is exactly why a flask saves the run on the turn a
// huge intent lands. Sources: battle drops, the shop, one event, and the
// Bottomless Flask relic.

export const POTIONS = {
  fire:   { name: 'Fire Flask',      icon: 'flame',  color: '#e0523a', text: 'Deal 20 damage to an enemy.', dmg: 20, target: true },
  block:  { name: 'Stonebrew',       icon: 'shield', color: '#3a7ca5', text: 'Gain 15 Block.', block: 15 },
  energy: { name: 'Bright Oil',      icon: 'star',   color: '#e8c34a', text: 'Gain 2 Energy. Draw 2.', energy: 2, draw: 2 },
  heal:   { name: 'Mending Draught', icon: 'heart',  color: '#6bbf73', text: 'Heal 18 HP.', heal: 18 },
  swift:  { name: 'Swift Tonic',     icon: 'arc',    color: '#39d0c4', text: 'Draw 3 cards.', draw: 3 },
};
export const POTION_BELT = 2;

/** Add a flask if the belt has room; returns whether it was taken. */
export function gainPotion(run, id) {
  if (run.potions.length >= POTION_BELT) return false;
  run.potions.push(id);
  run.log.push('Potion gained: ' + POTIONS[id].name + '.');
  return true;
}

export function randomPotion(run) {
  return pickFrom(run, Object.keys(POTIONS));
}

// ---------------------------------------------------------------------------
// 4. Relics and enemies
// ---------------------------------------------------------------------------
// Relics are passive run-long modifiers checked at the moment they apply
// (battle start, gold gain, shop pricing, ...) rather than via an event
// bus — with ten of them, explicit checks stay easier to audit.

export const RELICS = {
  ember:   { name: 'Ember Charm',       icon: 'flame',  text: 'Start each battle with 6 Block.' },
  lens:    { name: 'Prism Lens',        icon: 'eye',    text: 'Draw 6 cards on turn 1.' },
  purse:   { name: 'Sunken Purse',      icon: 'coin',   text: 'Gain 25% more gold.' },
  bell:    { name: 'Tide Bell',         icon: 'bell',   text: 'Gain 1 Energy on turn 1.' },
  heart2:  { name: 'Coal Heart',        icon: 'heart',  text: '+10 Max HP, heal 10.' },
  mirror2: { name: 'Silver Mirror',     icon: 'mirror', text: 'Enemies start with 1 Vulnerable.' },
  boots:   { name: 'Wader Boots',       icon: 'wave',   text: 'Rest sites heal 10 more.' },
  key:     { name: 'Vault Key',         icon: 'key',    text: 'Shop prices are 20% lower.' },
  crown:   { name: 'Ashen Crown',       icon: 'pyre',   text: 'Your first Attack each turn deals +4.' },
  flask:   { name: 'Bottomless Flask',  icon: 'drop',   text: 'Start the run with a potion; potions drop twice as often.' },
};

// Enemy move lists cycle in order (starting at a random offset), so an
// intent is always honest: what is telegraphed is what happens. Move
// tuples are [type, value] with type atk | block | buff | debuff | burn |
// ward. `hue`/`shape` are rendering hints consumed by render.js.
export const ENEMIES = {
  mite:    { name: 'Cinder Mite',    hp: 22,  hue: 18,  shape: 'mite',   moves: [['atk', 6], ['atk', 7], ['buff', 2]] },
  eel:     { name: 'Gutter Eel',     hp: 30,  hue: 160, shape: 'eel',    moves: [['atk', 8], ['debuff', 1], ['atk', 5], ['atk', 10]] },
  warden:  { name: 'Silt Warden',    hp: 42,  hue: 210, shape: 'warden', moves: [['block', 8], ['atk', 9], ['atk', 11]] },
  moth:    { name: 'Ash Moth',       hp: 26,  hue: 280, shape: 'moth',   moves: [['burn', 2], ['atk', 6], ['atk', 8]] },
  crab:    { name: 'Vault Crab',     hp: 48,  hue: 350, shape: 'crab',   moves: [['atk', 10], ['block', 10], ['atk', 13]] },
  shade:   { name: 'Drowned Shade',  hp: 36,  hue: 250, shape: 'shade',  moves: [['atk', 7], ['atk', 7], ['debuff', 2], ['atk', 14]] },
  // Support enemy: it never hits hard, but it keeps its partner armoured
  // and angry, so target priority matters in two-enemy rooms.
  acolyte: { name: 'Wick Acolyte',   hp: 28,  hue: 95,  shape: 'shade',  moves: [['ward', 9], ['atk', 5], ['ward', 9], ['buff', 2]] },
  bell:    { name: 'Bell Golem',     hp: 78,  hue: 45,  shape: 'golem',  elite: true, moves: [['atk', 12], ['block', 12], ['atk', 16], ['buff', 3]] },
  queen:   { name: 'Moth Matriarch', hp: 70,  hue: 300, shape: 'moth',   elite: true, moves: [['burn', 3], ['atk', 11], ['atk', 9], ['debuff', 1]] },
  keeper:  { name: 'THE FIRST KEEPER', hp: 122, hue: 35, shape: 'keeper', boss: true,
             moves: [['atk', 14], ['burn', 3], ['block', 16], ['atk', 18], ['buff', 3], ['atk', 22]] },
};

/** Effective definition of a card instance, upgrades merged in. */
export function cardDef(inst) {
  const base = CARDS[inst.id];
  if (!inst.up) return { ...base, id: inst.id, up: false };
  return { ...base, ...base.up, id: inst.id, up: true, name: base.name + '+' };
}

// Card instances are {uid, id, up}. uids only need uniqueness within a
// run, so the counter resets in newRun().
let nextCardUid = 1;
export const mkCard = (id, up = false) => ({ uid: nextCardUid++, id, up });

// ---------------------------------------------------------------------------
// 5. Run creation and map generation
// ---------------------------------------------------------------------------

const STARTER_DECK = [
  'trim', 'trim', 'trim', 'trim',
  'shield', 'shield', 'shield', 'shield',
  'flare', 'sweep',
];

export function newRun(seed) {
  nextCardUid = 1;
  const rng = mulberry32(seed);
  return {
    seed,
    rng,
    screen: 'map',
    floor: 0,
    hp: 80,
    maxHp: 80,
    gold: 60,
    deck: STARTER_DECK.map((id) => mkCard(id)),
    relics: [],
    potions: [],
    map: genMap(rng),
    node: null,
    battle: null,
    reward: null,
    shop: null,
    event: null,
    log: ['The vault door sighs shut behind you.'],
    kills: 0,
    cardsPlayed: 0,
    turns: 0,
    message: '',
  };
}

/**
 * 9 columns: a single entry battle, 7 mixed floors of 3 rooms, then the
 * boss. Column 1 is always battles (a gentle on-ramp with the starter
 * deck), column 7 is elite/rest/elite so the player chooses between one
 * more relic and arriving healed. Each node links to 1–3 nodes in the
 * next column (adjacent rows only, so paths read cleanly), and a repair
 * pass guarantees every node is reachable from somewhere.
 */
export function genMap(rng) {
  const columns = [];
  const mixedKinds = ['battle', 'battle', 'battle', 'elite', 'rest', 'shop', 'event'];
  for (let col = 0; col < 9; col++) {
    const rowsInColumn = col === 0 || col === 8 ? 1 : 3;
    const column = [];
    for (let row = 0; row < rowsInColumn; row++) {
      let kind;
      if (col === 0 || col === 1) kind = 'battle';
      else if (col === 8) kind = 'boss';
      else if (col === 7) kind = row === 1 ? 'rest' : 'elite';
      else kind = mixedKinds[Math.floor(rng() * mixedKinds.length)];
      column.push({ col, row, kind, next: [], done: false, id: col + '-' + row });
    }
    columns.push(column);
  }
  for (let col = 0; col < 8; col++) {
    for (const node of columns[col]) {
      const nextColumn = columns[col + 1];
      const near = nextColumn.filter(
        (t) => Math.abs(t.row - node.row) <= 1 || nextColumn.length === 1,
      );
      const chosen = new Set();
      chosen.add(near[Math.floor(rng() * near.length)].id);
      if (rng() < 0.55 && near.length > 1) {
        chosen.add(near[Math.floor(rng() * near.length)].id);
      }
      node.next = [...chosen];
    }
    // Repair pass: an orphaned room would be dead content on the map.
    for (const target of columns[col + 1]) {
      const reachableFromSomewhere = columns[col].some((n) => n.next.includes(target.id));
      if (!reachableFromSomewhere) {
        const nearest = columns[col].reduce((best, candidate) =>
          Math.abs(candidate.row - target.row) < Math.abs(best.row - target.row)
            ? candidate
            : best);
        nearest.next.push(target.id);
      }
    }
  }
  return columns;
}

/** Nodes the player may enter next (the entry column before any move). */
export function reachable(run) {
  if (!run.node) return run.map[0];
  const current = run.map.flat().find((n) => n.id === run.node);
  return run.map[current.col + 1].filter((n) => current.next.includes(n.id));
}

// ---------------------------------------------------------------------------
// 6. Battle lifecycle
// ---------------------------------------------------------------------------

function spawnEnemy(run, id, hpScale) {
  const def = ENEMIES[id];
  const hp = Math.round(def.hp * hpScale);
  return {
    id,
    name: def.name,
    hue: def.hue,
    shape: def.shape,
    elite: !!def.elite,
    boss: !!def.boss,
    hp,
    maxHp: hp,
    block: 0,
    strength: 0,
    weak: 0,
    vuln: 0,
    burn: 0,
    moveIdx: randInt(run, def.moves.length),
    moves: def.moves,
  };
}

/**
 * Which enemies a room contains. Normal rooms scale gently with depth and
 * gain a second (later occasionally third) enemy; elites are a single
 * scaled-up foe; the boss is fixed. Pool composition shifts by floor so
 * early fights teach one mechanic at a time.
 */
function encounterFor(run, kind) {
  const floor = run.floor;
  if (kind === 'boss') return ['keeper'];
  if (kind === 'elite') return [run.rng() < 0.5 ? 'bell' : 'queen'];
  const pool = floor < 2
    ? ['mite', 'mite', 'eel', 'moth']
    : floor < 5
      ? ['mite', 'eel', 'warden', 'moth', 'shade', 'acolyte']
      : ['eel', 'warden', 'crab', 'shade', 'moth', 'acolyte'];
  const count = floor === 0 ? 1 : run.rng() < 0.35 ? 2 : 1;
  const ids = Array.from({ length: count }, () => pickFrom(run, pool));
  if (floor >= 5 && run.rng() < 0.3) ids.push(pickFrom(run, pool));
  return ids;
}

export function startBattle(run, kind) {
  const hpScale = kind === 'boss' ? 1
    : kind === 'elite' ? 1 + run.floor * 0.03
    : 1 + run.floor * 0.05;
  const battle = {
    kind,
    enemies: encounterFor(run, kind).map((id) => spawnEnemy(run, id, hpScale)),
    drawPile: shuffle(run, run.deck.map((c) => ({ ...c }))),
    hand: [],
    discard: [],
    exhaust: [],
    energy: 3,
    maxEnergy: 3,
    block: 0,
    strength: 0,
    furnace: 0,
    weak: 0,
    turn: 0,
    nextEnergy: 0,
    selected: -1,
    over: false,
    floaters: [],
    attackedThisTurn: false,
  };
  // Battle-start relics.
  if (run.relics.includes('ember')) battle.block += 6;
  if (run.relics.includes('mirror2')) {
    for (const enemy of battle.enemies) enemy.vuln += 1;
  }
  run.battle = battle;
  run.screen = 'battle';
  startTurn(run, true);
  run.log.push(kind === 'boss'
    ? 'The First Keeper rises from the black water.'
    : 'Something stirs in the dark…');
}

/** In-place Fisher–Yates using the run stream. */
export function shuffle(run, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(run, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Draw up to the 10-card hand limit, reshuffling discard when needed. */
export function drawCards(run, count) {
  const battle = run.battle;
  for (let drawn = 0; drawn < count; drawn++) {
    if (battle.hand.length >= 10) return;
    if (battle.drawPile.length === 0) {
      if (battle.discard.length === 0) return;
      battle.drawPile = shuffle(run, battle.discard);
      battle.discard = [];
      run.log.push('Discard shuffled back into the deck.');
    }
    battle.hand.push(battle.drawPile.pop());
  }
}

/**
 * Begin the player's turn: Block resets (except the Ember Charm's opening
 * Block on turn 1), Furnace Heart adds its Block, Energy refills plus any
 * banked bonus, and a fresh hand is drawn.
 *
 * Status timing note: Weak/Vulnerable tick down at the END of the
 * afflicted side's turn (see endTurn), never here. Ticking at turn start
 * made 1 Weak expire before it blunted anything, silently halving every
 * Weak card in the pool.
 */
export function startTurn(run, first = false) {
  const battle = run.battle;
  battle.turn++;
  run.turns++;
  battle.block = first ? battle.block : 0;
  if (battle.furnace) battle.block += battle.furnace;
  battle.energy = battle.maxEnergy
    + battle.nextEnergy
    + (first && run.relics.includes('bell') ? 1 : 0);
  battle.nextEnergy = 0;
  battle.selected = -1;
  battle.attackedThisTurn = false;
  drawCards(run, first && run.relics.includes('lens') ? 6 : 5);
}

/** The enemy's telegraphed next move, with Weak already applied to attacks. */
export function intentOf(enemy) {
  const [type, value] = enemy.moves[enemy.moveIdx % enemy.moves.length];
  switch (type) {
    case 'atk': {
      let dmg = value + enemy.strength;
      if (enemy.weak > 0) dmg = Math.floor(dmg * 0.75);
      return { type, value: dmg, label: '⚔ ' + dmg };
    }
    case 'block': return { type, value, label: '◆ ' + value };
    case 'ward': return { type, value, label: '◆ Ward ' + value };
    case 'buff': return { type, value, label: '▲ STR+' + value };
    case 'debuff': return { type, value, label: '▼ Weak ' + value };
    default: return { type, value, label: '♨ Burn ' + value };
  }
}

const livingEnemies = (battle) => battle.enemies.filter((e) => !e.dead);

/**
 * Apply raw damage to one enemy: Vulnerable multiplies first, then Block
 * absorbs. Records a floating-text entry and handles the death bookkeeping
 * exactly once. Returns whether the enemy is dead afterwards.
 */
function hitEnemy(run, enemy, rawDamage) {
  let dmg = rawDamage;
  if (enemy.vuln > 0) dmg = Math.floor(dmg * 1.5);
  const blocked = Math.min(enemy.block, dmg);
  enemy.block -= blocked;
  dmg -= blocked;
  enemy.hp -= dmg;
  run.battle.floaters.push({
    target: enemy,
    text: dmg > 0 ? '-' + dmg : 'blocked',
    t: 0,
  });
  if (enemy.hp <= 0 && !enemy.dead) {
    enemy.dead = true;
    run.kills++;
    run.log.push(enemy.name + ' crumbles into wet ash.');
  }
  return enemy.dead;
}

/** Whether playing this card requires choosing a target enemy. */
export function needsTarget(inst) {
  const def = cardDef(inst);
  return !def.all && !!(def.dmg || def.dmgFromBlock || def.burn || def.weak || def.vuln);
}

/**
 * Total telegraphed damage arriving at end of turn (attack and Burn
 * intents), so the UI can warn "incoming 18 vs Block 6" instead of making
 * the player sum intents by eye. An enemy that will burn to death before
 * acting is excluded — it never swings.
 */
export function incomingDamage(run) {
  if (!run.battle) return 0;
  let total = 0;
  for (const enemy of run.battle.enemies) {
    if (enemy.dead) continue;
    if (enemy.burn >= enemy.hp + enemy.block) continue;
    const intent = intentOf(enemy);
    if (intent.type === 'atk' || intent.type === 'burn') total += intent.value;
  }
  return total;
}

/**
 * Damage a card would deal to a specific enemy right now — Strength,
 * player Weak, enemy Vulnerable, Burn/Block payoffs and Ashen Crown all
 * included. This lives in the engine (not the renderer) so the hover
 * preview can never drift from real resolution; playCard uses the same
 * arithmetic via rawHitDamage().
 */
function rawHitDamage(run, def, enemy) {
  const battle = run.battle;
  let base = def.dmgFromBlock ? battle.block : (def.dmg || 0);
  if (def.dmgPerBurn) base += def.dmgPerBurn * enemy.burn;
  // Bulwark Slam converts Block directly: no Strength on top.
  let raw = base + (def.dmgFromBlock ? 0 : battle.strength);
  if (def.kind === 'attack' && !battle.attackedThisTurn && run.relics.includes('crown')) {
    raw += 4;
  }
  if (battle.weak > 0) raw = Math.floor(raw * 0.75);
  return raw;
}

export function previewDamage(run, inst, enemy) {
  const battle = run.battle;
  const def = cardDef(inst);
  if (!battle || !enemy) return 0;
  if (!def.dmg && !def.dmgFromBlock) return 0;
  let raw = rawHitDamage(run, def, enemy);
  if (enemy.vuln > 0) raw = Math.floor(raw * 1.5);
  return raw * (def.hits || 1);
}

// ---------------------------------------------------------------------------
// 7. Card and potion resolution, enemy phase
// ---------------------------------------------------------------------------

/**
 * Play the card at handIdx, optionally at targetIdx. Returns false (and
 * sets run.message) when unaffordable. Resolution order: pay Energy,
 * snapshot pre-existing Block (Warding Glyph cares about Block from
 * *before* it resolves), hit every target, apply statuses, then the
 * player's own gains, then draw effects, then file the card away
 * (powers and Exhaust cards leave the battle; the rest discard).
 */
export function playCard(run, handIdx, targetIdx = 0) {
  const battle = run.battle;
  const inst = battle.hand[handIdx];
  if (!inst || battle.over) return false;
  const def = cardDef(inst);
  if (def.cost > battle.energy) {
    run.message = 'Not enough Energy!';
    return false;
  }
  const alive = livingEnemies(battle);
  const requested = battle.enemies[targetIdx];
  const target = requested && !requested.dead ? requested : alive[0];
  const hadBlockBefore = battle.block > 0;

  battle.energy -= def.cost;
  battle.hand.splice(handIdx, 1);
  run.cardsPlayed++;

  const targets = def.all ? alive : target ? [target] : [];
  let scoredKill = false;
  for (const enemy of targets) {
    if (def.dmg || def.dmgFromBlock) {
      for (let hit = 0; hit < (def.hits || 1); hit++) {
        const wasDead = enemy.dead;
        hitEnemy(run, enemy, rawHitDamage(run, def, enemy));
        if (enemy.dead && !wasDead) scoredKill = true;
      }
    }
    if (def.burn) enemy.burn += def.burn;
    if (def.weak) enemy.weak += def.weak;
    if (def.vuln) enemy.vuln += def.vuln;
    if (def.weakAll) enemy.weak += def.weakAll;
    if (def.vulnAll) enemy.vuln += def.vulnAll;
  }
  // Single-target cards with an "to ALL" rider (Soot Veil, Dousing Wave
  // is already all-target) still splash the bystanders.
  if (def.weakAll || def.vulnAll) {
    for (const enemy of alive) {
      if (targets.includes(enemy)) continue;
      if (def.weakAll) enemy.weak += def.weakAll;
      if (def.vulnAll) enemy.vuln += def.vulnAll;
    }
  }

  if (def.block) battle.block += def.block;
  if (def.energy) battle.energy += def.energy;
  if (def.nextEnergy) battle.nextEnergy += def.nextEnergy;
  if (def.strength) battle.strength += def.strength;
  if (def.furnace) battle.furnace += def.furnace;
  if (def.gold) run.gold += def.gold;
  if (def.healOnKill && scoredKill) {
    run.hp = Math.min(run.maxHp, run.hp + def.healOnKill);
  }
  if (def.kind === 'attack') battle.attackedThisTurn = true;
  if (def.draw) drawCards(run, def.draw);
  if (def.drawIfBlock && hadBlockBefore) drawCards(run, def.drawIfBlock);

  (def.exhaust || def.kind === 'power' ? battle.exhaust : battle.discard).push(inst);
  run.log.push('Played ' + def.name + '.');
  run.message = '';
  checkBattleEnd(run);
  return true;
}

/**
 * Drink the flask at belt index `idx`. Free action, usable any time on
 * the player's battle turn. Targeted flasks (Fire) need an enemy index;
 * the rest resolve immediately.
 */
export function usePotion(run, idx, targetIdx = 0) {
  const battle = run.battle;
  const id = run.potions[idx];
  if (!battle || battle.over || !id) return false;
  const potion = POTIONS[id];
  const alive = livingEnemies(battle);
  const requested = battle.enemies[targetIdx];
  const target = requested && !requested.dead ? requested : alive[0];
  if (potion.target && !target) return false;

  run.potions.splice(idx, 1);
  if (potion.dmg && target) hitEnemy(run, target, potion.dmg);
  if (potion.block) battle.block += potion.block;
  if (potion.energy) battle.energy += potion.energy;
  if (potion.heal) run.hp = Math.min(run.maxHp, run.hp + potion.heal);
  if (potion.draw) drawCards(run, potion.draw);
  run.log.push('Drank ' + potion.name + '.');
  run.message = '';
  checkBattleEnd(run);
  return true;
}

/**
 * End the player's turn and run the enemy phase. Order matters:
 *   1. the player's Weak ticks (before enemies can re-apply it — ticking
 *      afterwards would erase a fresh 1 Weak before it ever mattered);
 *   2. hand discards;
 *   3. each enemy burns first, then acts on its telegraphed intent, then
 *      its own Weak/Vulnerable tick;
 *   4. death check, battle-end check, next player turn.
 */
export function endTurn(run) {
  const battle = run.battle;
  if (!battle || battle.over) return;
  if (battle.weak > 0) battle.weak--;
  battle.discard.push(...battle.hand);
  battle.hand = [];

  for (const enemy of battle.enemies) {
    if (enemy.dead) continue;

    if (enemy.burn > 0) {
      enemy.hp -= enemy.burn;
      battle.floaters.push({ target: enemy, text: '♨-' + enemy.burn, t: 0 });
      enemy.burn--;
      if (enemy.hp <= 0) {
        enemy.dead = true;
        run.kills++;
        run.log.push(enemy.name + ' burns away.');
      }
    }
    if (enemy.dead) {
      if (enemy.vuln > 0) enemy.vuln--;
      if (enemy.weak > 0) enemy.weak--;
      continue;
    }

    const intent = intentOf(enemy);
    enemy.moveIdx++;
    if (intent.type === 'atk') {
      const blocked = Math.min(battle.block, intent.value);
      battle.block -= blocked;
      const dmg = intent.value - blocked;
      run.hp -= dmg;
      battle.floaters.push({
        target: 'player',
        text: dmg > 0 ? '-' + dmg : 'blocked',
        t: 0,
      });
      run.log.push(enemy.name + ' hits for ' + dmg
        + (blocked ? ' (' + blocked + ' blocked)' : '') + '.');
    } else if (intent.type === 'block') {
      enemy.block += intent.value;
    } else if (intent.type === 'ward') {
      // Wick Acolyte: armour every living ally, itself at half value.
      for (const ally of battle.enemies) {
        if (!ally.dead) ally.block += ally === enemy ? Math.ceil(intent.value / 2) : intent.value;
      }
      run.log.push(enemy.name + ' wards its allies (+' + intent.value + ' Block).');
    } else if (intent.type === 'buff') {
      enemy.strength += intent.value;
    } else if (intent.type === 'debuff') {
      battle.weak = (battle.weak || 0) + intent.value;
      run.log.push('You feel Weak — attacks deal 25% less.');
    } else if (intent.type === 'burn') {
      run.hp -= intent.value;
      battle.floaters.push({ target: 'player', text: '♨-' + intent.value, t: 0 });
    }

    if (enemy.vuln > 0) enemy.vuln--;
    if (enemy.weak > 0) enemy.weak--;
    if (run.hp <= 0) {
      run.hp = 0;
      run.screen = 'dead';
      return;
    }
  }

  if (checkBattleEnd(run)) return;
  startTurn(run);
}

// ---------------------------------------------------------------------------
// 8. Rewards, relics, rooms, events
// ---------------------------------------------------------------------------

/**
 * If every enemy is dead, settle the room: gold (Sunken Purse applies),
 * a 3-card draft, a relic from elites, and a potion drop roll (35% after
 * a normal fight, guaranteed after an elite, doubled by Bottomless
 * Flask, belt permitting). Boss victory ends the run instead.
 */
export function checkBattleEnd(run) {
  const battle = run.battle;
  if (!battle || battle.enemies.some((e) => !e.dead)) return false;
  battle.over = true;

  const baseGold = battle.kind === 'boss' ? 0
    : battle.kind === 'elite' ? 55
    : 18 + randInt(run, 14);
  const gold = Math.round(baseGold * (run.relics.includes('purse') ? 1.25 : 1));
  run.gold += gold;
  if (battle.kind === 'boss') {
    run.screen = 'victory';
    return true;
  }

  const choices = draftChoices(run, 3, battle.kind === 'elite');
  let relic = null;
  if (battle.kind === 'elite') {
    const unowned = Object.keys(RELICS).filter((r) => !run.relics.includes(r));
    if (unowned.length) {
      relic = pickFrom(run, unowned);
      gainRelic(run, relic);
    }
  }

  const dropChance = (battle.kind === 'elite' ? 1 : 0.35)
    * (run.relics.includes('flask') ? 2 : 1);
  let potion = null;
  if (run.rng() < Math.min(1, dropChance)) {
    potion = randomPotion(run);
    if (!gainPotion(run, potion)) potion = null; // belt full: it stays in the water
  }

  run.reward = { gold, choices, relic, potion, kind: battle.kind };
  run.screen = 'reward';
  return true;
}

export function gainRelic(run, id) {
  run.relics.push(id);
  if (id === 'heart2') {
    run.maxHp += 10;
    run.hp = Math.min(run.maxHp, run.hp + 10);
  }
  if (id === 'flask') gainPotion(run, randomPotion(run));
  run.log.push('Relic gained: ' + RELICS[id].name + '.');
}

/** Stock a shop: 4 cards, one relic, one flask, one card-removal. */
function stockShop(run) {
  const discount = run.relics.includes('key') ? 0.8 : 1;
  const shuffledPool = shuffle(run, [...REWARD_POOL]);
  const unownedRelics = Object.keys(RELICS).filter((r) => !run.relics.includes(r));
  return {
    cards: shuffledPool.slice(0, 4).map((id) => ({
      card: mkCard(id),
      price: Math.round((45 + CARDS[id].cost * 25) * discount),
      sold: false,
    })),
    relic: unownedRelics.length
      ? { id: pickFrom(run, unownedRelics), price: Math.round(150 * discount), sold: false }
      : null,
    removePrice: Math.round(75 * discount),
    removed: false,
    potion: { id: randomPotion(run), price: Math.round(48 * discount), sold: false },
  };
}

/** Roll one of the three events. Effects resolve in applyEvent(). */
function rollEvent(run) {
  const roll = run.rng();
  if (roll < 0.36) {
    return {
      title: 'A Drowned Shrine',
      body: 'Coins glint under black water. Something glints back.',
      options: [
        { label: 'Dive for the coins (+60 gold, lose 8 HP)', fx: 'dive' },
        { label: 'Light a candle (heal 12)', fx: 'candle' },
      ],
    };
  }
  if (roll < 0.7) {
    return {
      title: 'The Tolling Door',
      body: 'A door with no handle, only a slot shaped like a card.',
      options: [
        { label: 'Feed it a random card (gain a relic)', fx: 'feed' },
        { label: 'Walk away', fx: 'leave' },
      ],
    };
  }
  return {
    title: "The Alchemist's Raft",
    body: 'A hooded figure poles a raft of stoppered bottles. "One for the road, keeper?"',
    options: [
      { label: 'Buy a mystery flask (40 gold, gain a potion)', fx: 'flask' },
      { label: 'Trade blood for light (lose 6 HP, upgrade a card)', fx: 'bloodlight' },
    ],
  };
}

/** Move into a map node and set up whatever room it holds. */
export function enterNode(run, node) {
  run.node = node.id;
  run.floor = node.col;
  node.done = true;
  run.message = '';
  if (node.kind === 'battle' || node.kind === 'elite' || node.kind === 'boss') {
    startBattle(run, node.kind);
  } else if (node.kind === 'rest') {
    run.screen = 'rest';
  } else if (node.kind === 'shop') {
    run.shop = stockShop(run);
    run.screen = 'shop';
  } else if (node.kind === 'event') {
    run.event = rollEvent(run);
    run.screen = 'event';
  }
}

/** Resolve a chosen event option, then return to the map. */
export function applyEvent(run, fx) {
  switch (fx) {
    case 'dive':
      run.gold += 60;
      run.hp = Math.max(1, run.hp - 8);
      break;
    case 'candle':
      run.hp = Math.min(run.maxHp, run.hp + 12);
      break;
    case 'feed':
      if (run.deck.length > 5) {
        run.deck.splice(randInt(run, run.deck.length), 1);
        const unowned = Object.keys(RELICS).filter((r) => !run.relics.includes(r));
        if (unowned.length) gainRelic(run, pickFrom(run, unowned));
      }
      break;
    case 'flask':
      if (run.gold >= 40 && gainPotion(run, randomPotion(run))) {
        run.gold -= 40;
      } else {
        run.message = run.gold < 40
          ? 'Not enough gold for the flask.'
          : 'Your potion belt is full.';
      }
      break;
    case 'bloodlight': {
      run.hp = Math.max(1, run.hp - 6);
      const plain = run.deck.filter((c) => !c.up);
      if (plain.length) {
        const chosen = pickFrom(run, plain);
        chosen.up = true;
        run.log.push('Upgraded ' + CARDS[chosen.id].name + '.');
      }
      break;
    }
    default:
      break; // 'leave' and anything unknown: just walk away
  }
  run.screen = 'map';
}
