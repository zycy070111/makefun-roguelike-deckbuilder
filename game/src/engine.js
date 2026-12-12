// Embervault — an original roguelike deckbuilder. Pure game logic, no DOM.
// You are the last lantern-keeper descending a flooded vault: light is energy,
// cards are tools of the trade, and every room choice ends the run one way or another.
//
// Post-open improvement pass (this session): a two-slot potion belt (drops after
// battles, sold in shops, drunk with Q/W or a click), four new cards built around
// Burn and Block payoffs, two new relics, a new enemy and a third event, rarity-
// weighted card rewards, and timing fixes — Weak now lasts through the enemy turn
// it was meant to blunt, and Warding Glyph checks the Block you had *before* it.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// kind: attack | skill | power. fx keys drive resolveCard below.
export const CARDS = {
  trim:      { name: 'Trim the Wick', cost: 1, kind: 'attack', icon: 'flame', text: 'Deal 7 damage.', dmg: 7, up: { dmg: 10, text: 'Deal 10 damage.' } },
  shield:    { name: 'Brass Shutter', cost: 1, kind: 'skill', icon: 'shield', text: 'Gain 7 Block.', block: 7, up: { block: 10, text: 'Gain 10 Block.' } },
  flare:     { name: 'Signal Flare', cost: 1, kind: 'attack', icon: 'star', text: 'Deal 5. Apply 2 Burn.', dmg: 5, burn: 2, up: { dmg: 7, burn: 3, text: 'Deal 7. Apply 3 Burn.' } },
  oil:       { name: 'Lamp Oil', cost: 0, kind: 'skill', icon: 'drop', text: 'Gain 1 Energy. Draw 1.', energy: 1, draw: 1, exhaust: true, up: { energy: 2, text: 'Gain 2 Energy. Draw 1. Exhaust.' } },
  sweep:     { name: 'Sweeping Arc', cost: 1, kind: 'attack', icon: 'arc', text: 'Deal 5 to ALL enemies.', dmg: 5, all: true, up: { dmg: 8, text: 'Deal 8 to ALL enemies.' } },
  glare:     { name: 'Blinding Glare', cost: 1, kind: 'skill', icon: 'eye', text: 'Apply 2 Weak and 1 Vulnerable.', weak: 2, vuln: 1, up: { weak: 3, vuln: 2, text: 'Apply 3 Weak and 2 Vulnerable.' } },
  brace:     { name: 'Iron Brace', cost: 2, kind: 'skill', icon: 'wall', text: 'Gain 14 Block.', block: 14, up: { block: 18, text: 'Gain 18 Block.' } },
  twin:      { name: 'Twin Sparks', cost: 1, kind: 'attack', icon: 'twin', text: 'Deal 4 damage twice.', dmg: 4, hits: 2, up: { dmg: 5, text: 'Deal 5 damage twice.' } },
  stoke:     { name: 'Stoke the Fire', cost: 1, kind: 'power', icon: 'up', text: 'Gain 2 Strength.', strength: 2, up: { strength: 3, text: 'Gain 3 Strength.' } },
  mirror:    { name: 'Cracked Mirror', cost: 1, kind: 'skill', icon: 'mirror', text: 'Draw 2 cards.', draw: 2, up: { draw: 3, text: 'Draw 3 cards.' } },
  plunge:    { name: 'Plunge', cost: 2, kind: 'attack', icon: 'sword', text: 'Deal 16 damage.', dmg: 16, up: { dmg: 21, text: 'Deal 21 damage.' } },
  soot:      { name: 'Soot Veil', cost: 1, kind: 'skill', icon: 'veil', text: 'Gain 5 Block. Apply 1 Weak to ALL.', block: 5, weakAll: 1, up: { block: 8, weakAll: 2, text: 'Gain 8 Block. Apply 2 Weak to ALL.' } },
  kindle:    { name: 'Kindling', cost: 0, kind: 'attack', icon: 'flame', text: 'Deal 3. Apply 1 Burn.', dmg: 3, burn: 1, up: { dmg: 5, burn: 2, text: 'Deal 5. Apply 2 Burn.' } },
  heart:     { name: 'Furnace Heart', cost: 2, kind: 'power', icon: 'heart', text: 'At turn start, gain 4 Block.', furnace: 4, up: { furnace: 6, text: 'At turn start, gain 6 Block.' } },
  drown:     { name: 'Dousing Wave', cost: 2, kind: 'attack', icon: 'wave', text: 'Deal 9 to ALL. Apply 1 Vulnerable to ALL.', dmg: 9, all: true, vulnAll: 1, up: { dmg: 12, text: 'Deal 12 to ALL. Apply 1 Vulnerable to ALL.' } },
  pocket:    { name: 'Deep Pockets', cost: 1, kind: 'skill', icon: 'coin', text: 'Gain 5 Block and 8 gold.', block: 5, gold: 8, up: { block: 8, gold: 14, text: 'Gain 8 Block and 14 gold.' } },
  echo:      { name: 'Echoing Bell', cost: 1, kind: 'skill', icon: 'bell', text: 'Draw 1. Gain 1 Energy next turn.', draw: 1, nextEnergy: 1, up: { draw: 2, text: 'Draw 2. Gain 1 Energy next turn.' } },
  pyre:      { name: 'Funeral Pyre', cost: 3, kind: 'attack', icon: 'pyre', text: 'Deal 24. Apply 4 Burn.', dmg: 24, burn: 4, up: { dmg: 30, burn: 6, text: 'Deal 30. Apply 6 Burn.' } },
  warding:   { name: 'Warding Glyph', cost: 1, kind: 'skill', icon: 'glyph', text: 'Gain 4 Block. Draw 1 if you have Block.', block: 4, drawIfBlock: 1, up: { block: 7, text: 'Gain 7 Block. Draw 1 if you have Block.' } },
  siphon:    { name: 'Siphon Wick', cost: 1, kind: 'attack', icon: 'drop', text: 'Deal 6. Heal 3 if it kills.', dmg: 6, healOnKill: 3, up: { dmg: 9, healOnKill: 5, text: 'Deal 9. Heal 5 if it kills.' } },
  // --- new in the improvement pass: payoffs for the two engines the pool already had ---
  backdraft: { name: 'Backdraft', cost: 1, kind: 'attack', icon: 'arc', rarity: 'uncommon',
               text: 'Deal 4, +3 per Burn on it.', dmg: 4, dmgPerBurn: 3,
               up: { dmg: 6, dmgPerBurn: 4, text: 'Deal 6, +4 per Burn on it.' } },
  bulwark:   { name: 'Bulwark Slam', cost: 2, kind: 'attack', icon: 'wall', rarity: 'uncommon',
               text: 'Deal damage equal to your Block.', dmgFromBlock: 1,
               up: { cost: 1, text: 'Deal damage equal to your Block.' } },
  lantern:   { name: 'Glass Lantern', cost: 1, kind: 'skill', icon: 'star', rarity: 'rare',
               text: 'Gain 1 Energy. Draw 2. Exhaust.', energy: 1, draw: 2, exhaust: true,
               up: { energy: 2, text: 'Gain 2 Energy. Draw 2. Exhaust.' } },
  cinderstep:{ name: 'Cinderstep', cost: 0, kind: 'skill', icon: 'veil', rarity: 'common',
               text: 'Gain 4 Block. Apply 1 Weak.', block: 4, weak: 1,
               up: { block: 6, weak: 2, text: 'Gain 6 Block. Apply 2 Weak.' } },
};
export const REWARD_POOL = Object.keys(CARDS).filter((id) => !['trim', 'shield'].includes(id));
// Rarity drives reward/shop weighting; unmarked cards are common, the big finishers rare.
const RARE = new Set(['pyre', 'heart', 'plunge', 'drown']);
const UNCOMMON = new Set(['stoke', 'echo', 'siphon', 'warding', 'glare', 'brace']);
export function rarityOf(id) {
  return CARDS[id].rarity || (RARE.has(id) ? 'rare' : UNCOMMON.has(id) ? 'uncommon' : 'common');
}
// Weighted pick without replacement: common 6 / uncommon 3 / rare 1.5 (elite rewards
// triple the rare weight, so beating an elite visibly improves the draft).
export function draftChoices(run, n, elite = false) {
  const pool = [...REWARD_POOL];
  const weight = (id) => ({ common: 6, uncommon: 3, rare: elite ? 4.5 : 1.5 })[rarityOf(id)];
  const out = [];
  while (out.length < n && pool.length) {
    let total = 0;
    for (const id of pool) total += weight(id);
    let roll = run.rng() * total, pick = pool[pool.length - 1];
    for (const id of pool) { roll -= weight(id); if (roll <= 0) { pick = id; break; } }
    pool.splice(pool.indexOf(pick), 1);
    out.push(mkCard(pick, run.rng() < (elite ? 0.3 : 0.18)));
  }
  return out;
}

// Potions: one-shot flasks, belt holds two. Free actions — drinking one never costs
// Energy, which is exactly why they save runs the turn a huge intent lands.
export const POTIONS = {
  fire:   { name: 'Fire Flask', icon: 'flame', color: '#e0523a', text: 'Deal 20 damage to an enemy.', dmg: 20, target: true },
  block:  { name: 'Stonebrew', icon: 'shield', color: '#3a7ca5', text: 'Gain 15 Block.', block: 15 },
  energy: { name: 'Bright Oil', icon: 'star', color: '#e8c34a', text: 'Gain 2 Energy. Draw 2.', energy: 2, draw: 2 },
  heal:   { name: 'Mending Draught', icon: 'heart', color: '#6bbf73', text: 'Heal 18 HP.', heal: 18 },
  swift:  { name: 'Swift Tonic', icon: 'arc', color: '#39d0c4', text: 'Draw 3 cards.', draw: 3 },
};
export const POTION_BELT = 2;
export function gainPotion(run, id) {
  if (run.potions.length >= POTION_BELT) return false;
  run.potions.push(id);
  run.log.push('Potion gained: ' + POTIONS[id].name + '.');
  return true;
}
export function randomPotion(run) {
  const ids = Object.keys(POTIONS);
  return ids[Math.floor(run.rng() * ids.length)];
}

export const RELICS = {
  ember:  { name: 'Ember Charm', icon: 'flame', text: 'Start each battle with 6 Block.' },
  lens:   { name: 'Prism Lens', icon: 'eye', text: 'Draw 6 cards on turn 1.' },
  purse:  { name: 'Sunken Purse', icon: 'coin', text: 'Gain 25% more gold.' },
  bell:   { name: 'Tide Bell', icon: 'bell', text: 'Gain 1 Energy on turn 1.' },
  heart2: { name: 'Coal Heart', icon: 'heart', text: '+10 Max HP, heal 10.' },
  mirror2:{ name: 'Silver Mirror', icon: 'mirror', text: 'Enemies start with 1 Vulnerable.' },
  boots:  { name: 'Wader Boots', icon: 'wave', text: 'Rest sites heal 10 more.' },
  key:    { name: 'Vault Key', icon: 'key', text: 'Shop prices are 20% lower.' },
  crown:  { name: 'Ashen Crown', icon: 'pyre', text: 'Your first Attack each turn deals +4.' },
  flask:  { name: 'Bottomless Flask', icon: 'drop', text: 'Start the run with a potion; potions drop twice as often.' },
};

// moves: [type, value] type atk|block|buff|debuff(weak)|burn
export const ENEMIES = {
  mite:   { name: 'Cinder Mite', hp: 22, hue: 18, shape: 'mite', moves: [['atk', 6], ['atk', 7], ['buff', 2]] },
  eel:    { name: 'Gutter Eel', hp: 30, hue: 160, shape: 'eel', moves: [['atk', 8], ['debuff', 1], ['atk', 5], ['atk', 10]] },
  warden: { name: 'Silt Warden', hp: 42, hue: 210, shape: 'warden', moves: [['block', 8], ['atk', 9], ['atk', 11]] },
  moth:   { name: 'Ash Moth', hp: 26, hue: 280, shape: 'moth', moves: [['burn', 2], ['atk', 6], ['atk', 8]] },
  crab:   { name: 'Vault Crab', hp: 48, hue: 350, shape: 'crab', moves: [['atk', 10], ['block', 10], ['atk', 13]] },
  shade:  { name: 'Drowned Shade', hp: 36, hue: 250, shape: 'shade', moves: [['atk', 7], ['atk', 7], ['debuff', 2], ['atk', 14]] },
  // A support enemy: it never hits hard, but it keeps its partner armoured and angry,
  // so target priority finally matters in two-enemy rooms.
  acolyte:{ name: 'Wick Acolyte', hp: 28, hue: 95, shape: 'shade', moves: [['ward', 9], ['atk', 5], ['ward', 9], ['buff', 2]] },
  bell:   { name: 'Bell Golem', hp: 78, hue: 45, shape: 'golem', elite: true, moves: [['atk', 12], ['block', 12], ['atk', 16], ['buff', 3]] },
  queen:  { name: 'Moth Matriarch', hp: 70, hue: 300, shape: 'moth', elite: true, moves: [['burn', 3], ['atk', 11], ['atk', 9], ['debuff', 1]] },
  keeper: { name: 'THE FIRST KEEPER', hp: 122, hue: 35, shape: 'keeper', boss: true,
            moves: [['atk', 14], ['burn', 3], ['block', 16], ['atk', 18], ['buff', 3], ['atk', 22]] },
};

export function cardDef(inst) {
  const base = CARDS[inst.id];
  if (!inst.up) return { ...base, id: inst.id, up: false };
  return { ...base, ...base.up, id: inst.id, up: true, name: base.name + '+' };
}

let uid = 1;
export const mkCard = (id, up = false) => ({ uid: uid++, id, up });

export function newRun(seed) {
  uid = 1;
  const rng = mulberry32(seed);
  const deck = ['trim', 'trim', 'trim', 'trim', 'shield', 'shield', 'shield', 'shield', 'flare', 'sweep']
    .map((id) => mkCard(id));
  return {
    seed, rng, screen: 'map', floor: 0, hp: 80, maxHp: 80, gold: 60,
    deck, relics: [], potions: [], map: genMap(rng), node: null, battle: null,
    reward: null, shop: null, event: null, log: ['The vault door sighs shut behind you.'],
    kills: 0, cardsPlayed: 0, turns: 0, message: '',
  };
}

// 9 columns: start -> 7 mixed floors -> boss. Each node links to 1-3 in next column.
export function genMap(rng) {
  const cols = [];
  const kinds = ['battle', 'battle', 'battle', 'elite', 'rest', 'shop', 'event'];
  for (let c = 0; c < 9; c++) {
    const rows = c === 0 || c === 8 ? 1 : 3;
    const col = [];
    for (let r = 0; r < rows; r++) {
      let kind = 'battle';
      if (c === 0) kind = 'battle';
      else if (c === 8) kind = 'boss';
      else if (c === 7) kind = r === 1 ? 'rest' : 'elite';
      else if (c === 1) kind = 'battle';
      else kind = kinds[Math.floor(rng() * kinds.length)];
      col.push({ col: c, row: r, kind, next: [], done: false, id: c + '-' + r });
    }
    cols.push(col);
  }
  for (let c = 0; c < 8; c++) {
    for (const n of cols[c]) {
      const targets = cols[c + 1];
      const near = targets.filter((t) => Math.abs(t.row - n.row) <= 1 || targets.length === 1);
      const pick = new Set();
      pick.add(near[Math.floor(rng() * near.length)].id);
      if (rng() < 0.55 && near.length > 1) pick.add(near[Math.floor(rng() * near.length)].id);
      n.next = [...pick];
    }
    // guarantee every next node is reachable
    for (const t of cols[c + 1]) {
      if (!cols[c].some((n) => n.next.includes(t.id))) {
        const src = cols[c].reduce((a, b) => (Math.abs(b.row - t.row) < Math.abs(a.row - t.row) ? b : a));
        src.next.push(t.id);
      }
    }
  }
  return cols;
}

export function reachable(run) {
  if (!run.node) return run.map[0];
  const cur = run.map.flat().find((n) => n.id === run.node);
  return run.map[cur.col + 1].filter((n) => cur.next.includes(n.id));
}

function spawnEnemy(run, id, scale) {
  const d = ENEMIES[id];
  const hp = Math.round(d.hp * scale);
  return { id, name: d.name, hue: d.hue, shape: d.shape, elite: !!d.elite, boss: !!d.boss,
           hp, maxHp: hp, block: 0, strength: 0, weak: 0, vuln: 0, burn: 0,
           moveIdx: Math.floor(run.rng() * d.moves.length), moves: d.moves };
}

export function startBattle(run, kind) {
  const floor = run.floor;
  const scale = kind === 'boss' ? 1 : kind === 'elite' ? 1 + floor * 0.03 : 1 + floor * 0.05;
  let ids;
  if (kind === 'boss') ids = ['keeper'];
  else if (kind === 'elite') ids = [run.rng() < 0.5 ? 'bell' : 'queen'];
  else {
    const pool = floor < 2 ? ['mite', 'mite', 'eel', 'moth']
      : floor < 5 ? ['mite', 'eel', 'warden', 'moth', 'shade', 'acolyte']
      : ['eel', 'warden', 'crab', 'shade', 'moth', 'acolyte'];
    const n = floor === 0 ? 1 : run.rng() < 0.35 ? 2 : 1;
    ids = Array.from({ length: n }, () => pool[Math.floor(run.rng() * pool.length)]);
    if (floor >= 5 && run.rng() < 0.3) ids.push(pool[Math.floor(run.rng() * pool.length)]);
  }
  const drawPile = shuffle(run, run.deck.map((c) => ({ ...c })));
  const b = {
    kind, enemies: ids.map((id) => spawnEnemy(run, id, scale)),
    drawPile, hand: [], discard: [], exhaust: [],
    energy: 3, maxEnergy: 3, block: 0, strength: 0, furnace: 0, weak: 0,
    turn: 0, nextEnergy: 0, selected: -1, over: false, floaters: [], attackedThisTurn: false,
  };
  if (run.relics.includes('ember')) b.block += 6;
  if (run.relics.includes('mirror2')) b.enemies.forEach((e) => (e.vuln += 1));
  run.battle = b;
  run.screen = 'battle';
  startTurn(run, true);
  run.log.push(kind === 'boss' ? 'The First Keeper rises from the black water.' : 'Something stirs in the dark…');
}

export function shuffle(run, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(run.rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function drawCards(run, n) {
  const b = run.battle;
  for (let i = 0; i < n; i++) {
    if (b.hand.length >= 10) return;
    if (!b.drawPile.length) {
      if (!b.discard.length) return;
      b.drawPile = shuffle(run, b.discard); b.discard = [];
      run.log.push('Discard shuffled back into the deck.');
    }
    b.hand.push(b.drawPile.pop());
  }
}

export function startTurn(run, first = false) {
  const b = run.battle;
  b.turn++; run.turns++;
  b.block = first ? b.block : 0;
  if (b.furnace) b.block += b.furnace;
  b.energy = b.maxEnergy + b.nextEnergy + (first && run.relics.includes('bell') ? 1 : 0);
  b.nextEnergy = 0;
  b.selected = -1;
  b.attackedThisTurn = false;
  drawCards(run, first && run.relics.includes('lens') ? 6 : 5);
  // Weak/Vulnerable tick down at the END of the afflicted side's turn (see endTurn),
  // not here: decrementing at turn start made 1 Weak expire before it ever blunted
  // an attack, which silently halved every Weak card in the pool.
}

export function intentOf(e) {
  const [type, v] = e.moves[e.moveIdx % e.moves.length];
  if (type === 'atk') {
    let dmg = v + e.strength;
    if (e.weak > 0) dmg = Math.floor(dmg * 0.75);
    return { type, value: dmg, label: '⚔ ' + dmg };
  }
  if (type === 'block') return { type, value: v, label: '◆ ' + v };
  if (type === 'ward') return { type, value: v, label: '◆ Ward ' + v };
  if (type === 'buff') return { type, value: v, label: '▲ STR+' + v };
  if (type === 'debuff') return { type, value: v, label: '▼ Weak ' + v };
  return { type, value: v, label: '♨ Burn ' + v };
}

function hitEnemy(run, e, raw) {
  let dmg = raw;
  if (e.vuln > 0) dmg = Math.floor(dmg * 1.5);
  const blocked = Math.min(e.block, dmg);
  e.block -= blocked; dmg -= blocked;
  e.hp -= dmg;
  run.battle.floaters.push({ target: e, text: dmg > 0 ? '-' + dmg : 'blocked', t: 0 });
  if (e.hp <= 0 && !e.dead) { e.dead = true; run.kills++; run.log.push(e.name + ' crumbles into wet ash.'); }
  return e.dead;
}

export function needsTarget(inst) {
  const d = cardDef(inst);
  return !d.all && (d.dmg || d.dmgFromBlock || d.burn || d.weak || d.vuln);
}

// Total telegraphed attack damage this turn (Burn intents included), so the UI can
// warn "incoming 18 vs Block 6" instead of making the player sum intents by eye.
export function incomingDamage(run) {
  if (!run.battle) return 0;
  let total = 0;
  for (const e of run.battle.enemies) {
    if (e.dead) continue;
    // An enemy that burns to death at end of turn never swings.
    if (e.burn >= e.hp + e.block) continue;
    const it = intentOf(e);
    if (it.type === 'atk' || it.type === 'burn') total += it.value;
  }
  return total;
}

// Damage a card would deal to a specific enemy right now (Strength, Weak, Vulnerable,
// Burn/Block payoffs, Ashen Crown) — used for the hover preview in the renderer and
// kept in the engine so the preview can never drift from the real resolution.
export function previewDamage(run, inst, e) {
  const b = run.battle, d = cardDef(inst);
  if (!b || !e) return 0;
  let base = d.dmgFromBlock ? b.block : (d.dmg || 0);
  if (d.dmgPerBurn) base += d.dmgPerBurn * e.burn;
  if (!base && !d.dmgFromBlock) return 0;
  let raw = base + (d.dmgFromBlock ? 0 : b.strength);
  if (d.kind === 'attack' && !b.attackedThisTurn && run.relics.includes('crown')) raw += 4;
  if (b.weak > 0) raw = Math.floor(raw * 0.75);
  if (e.vuln > 0) raw = Math.floor(raw * 1.5);
  return raw * (d.hits || 1);
}

export function playCard(run, handIdx, targetIdx = 0) {
  const b = run.battle;
  const inst = b.hand[handIdx];
  if (!inst || b.over) return false;
  const d = cardDef(inst);
  if (d.cost > b.energy) { run.message = 'Not enough Energy!'; return false; }
  const alive = b.enemies.filter((e) => !e.dead);
  const target = b.enemies[targetIdx] && !b.enemies[targetIdx].dead ? b.enemies[targetIdx] : alive[0];
  const hadBlock = b.block > 0; // Warding Glyph cares about Block before it resolves
  b.energy -= d.cost;
  b.hand.splice(handIdx, 1);
  run.cardsPlayed++;
  const targets = d.all ? alive : target ? [target] : [];
  let killed = false;
  for (const e of targets) {
    const hits = d.hits || 1;
    for (let h = 0; h < hits; h++) if (d.dmg || d.dmgFromBlock) {
      let raw = d.dmgFromBlock ? b.block : d.dmg + b.strength;
      if (d.dmgPerBurn) raw += d.dmgPerBurn * e.burn;
      if (d.kind === 'attack' && !b.attackedThisTurn && run.relics.includes('crown')) raw += 4;
      if (b.weak > 0) raw = Math.floor(raw * 0.75);
      const wasDead = e.dead;
      hitEnemy(run, e, raw);
      if (e.dead && !wasDead) killed = true;
    }
    if (d.burn) e.burn += d.burn;
    if (d.weak) e.weak += d.weak;
    if (d.vuln) e.vuln += d.vuln;
    if (d.weakAll) e.weak += d.weakAll;
    if (d.vulnAll) e.vuln += d.vulnAll;
  }
  if (d.weakAll || d.vulnAll) for (const e of alive) {
    if (!targets.includes(e)) { if (d.weakAll) e.weak += d.weakAll; if (d.vulnAll) e.vuln += d.vulnAll; }
  }
  if (d.block) b.block += d.block;
  if (d.energy) b.energy += d.energy;
  if (d.nextEnergy) b.nextEnergy += d.nextEnergy;
  if (d.strength) b.strength += d.strength;
  if (d.furnace) b.furnace += d.furnace;
  if (d.gold) run.gold += d.gold;
  if (d.healOnKill && killed) run.hp = Math.min(run.maxHp, run.hp + d.healOnKill);
  if (d.kind === 'attack') b.attackedThisTurn = true;
  if (d.draw) drawCards(run, d.draw);
  if (d.drawIfBlock && hadBlock) drawCards(run, d.drawIfBlock);
  (d.exhaust || d.kind === 'power' ? b.exhaust : b.discard).push(inst);
  run.log.push('Played ' + d.name + '.');
  run.message = '';
  checkBattleEnd(run);
  return true;
}

// Drink a potion: free action, any time during your battle turn. Targeted flasks
// (Fire) need an enemy index; the rest resolve immediately.
export function usePotion(run, idx, targetIdx = 0) {
  const b = run.battle;
  const id = run.potions[idx];
  if (!b || b.over || !id) return false;
  const p = POTIONS[id];
  const alive = b.enemies.filter((e) => !e.dead);
  const target = b.enemies[targetIdx] && !b.enemies[targetIdx].dead ? b.enemies[targetIdx] : alive[0];
  if (p.target && !target) return false;
  run.potions.splice(idx, 1);
  if (p.dmg && target) hitEnemy(run, target, p.dmg);
  if (p.block) b.block += p.block;
  if (p.energy) b.energy += p.energy;
  if (p.heal) run.hp = Math.min(run.maxHp, run.hp + p.heal);
  if (p.draw) drawCards(run, p.draw);
  run.log.push('Drank ' + p.name + '.');
  run.message = '';
  checkBattleEnd(run);
  return true;
}

export function endTurn(run) {
  const b = run.battle;
  if (!b || b.over) return;
  // Your Weak ticks at the end of YOUR turn, before enemies can re-apply it —
  // ticking it after their turn would erase a fresh 1 Weak before you ever swing.
  if (b.weak > 0) b.weak--;
  b.discard.push(...b.hand); b.hand = [];
  for (const e of b.enemies) {
    if (e.dead) continue;
    if (e.burn > 0) { e.hp -= e.burn; b.floaters.push({ target: e, text: '♨-' + e.burn, t: 0 }); e.burn--; if (e.hp <= 0) { e.dead = true; run.kills++; run.log.push(e.name + ' burns away.'); } }
    if (e.dead) { if (e.vuln > 0) e.vuln--; if (e.weak > 0) e.weak--; continue; }
    const it = intentOf(e);
    e.moveIdx++;
    if (it.type === 'atk') {
      const blocked = Math.min(b.block, it.value);
      b.block -= blocked;
      const dmg = it.value - blocked;
      run.hp -= dmg;
      b.floaters.push({ target: 'player', text: dmg > 0 ? '-' + dmg : 'blocked', t: 0 });
      run.log.push(e.name + ' hits for ' + dmg + (blocked ? ' (' + blocked + ' blocked)' : '') + '.');
    } else if (it.type === 'block') e.block += it.value;
    else if (it.type === 'ward') {
      // Wick Acolyte: armour every living ally (itself included, at half value).
      for (const ally of b.enemies) if (!ally.dead) ally.block += ally === e ? Math.ceil(it.value / 2) : it.value;
      run.log.push(e.name + ' wards its allies (+' + it.value + ' Block).');
    }
    else if (it.type === 'buff') e.strength += it.value;
    else if (it.type === 'debuff') { b.weak = (b.weak || 0) + it.value; run.log.push('You feel Weak — attacks deal 25% less.'); }
    else if (it.type === 'burn') { run.hp -= it.value; b.floaters.push({ target: 'player', text: '♨-' + it.value, t: 0 }); }
    // Statuses tick after the afflicted enemy has acted (see startTurn note).
    if (e.vuln > 0) e.vuln--;
    if (e.weak > 0) e.weak--;
    if (run.hp <= 0) { run.hp = 0; run.screen = 'dead'; return; }
  }
  if (checkBattleEnd(run)) return;
  startTurn(run);
}

export function checkBattleEnd(run) {
  const b = run.battle;
  if (!b || b.enemies.some((e) => !e.dead)) return false;
  b.over = true;
  const base = b.kind === 'boss' ? 0 : b.kind === 'elite' ? 55 : 18 + Math.floor(run.rng() * 14);
  const gold = Math.round(base * (run.relics.includes('purse') ? 1.25 : 1));
  run.gold += gold;
  if (b.kind === 'boss') { run.screen = 'victory'; return true; }
  const choices = draftChoices(run, 3, b.kind === 'elite');
  let relic = null;
  if (b.kind === 'elite') {
    const unowned = Object.keys(RELICS).filter((r) => !run.relics.includes(r));
    if (unowned.length) { relic = unowned[Math.floor(run.rng() * unowned.length)]; gainRelic(run, relic); }
  }
  // Potion drop: 35% after a normal fight, guaranteed after an elite (belt permitting).
  const dropChance = (b.kind === 'elite' ? 1 : 0.35) * (run.relics.includes('flask') ? 2 : 1);
  let potion = null;
  if (run.rng() < Math.min(1, dropChance)) {
    potion = randomPotion(run);
    if (!gainPotion(run, potion)) potion = null; // belt full: it stays in the water
  }
  run.reward = { gold, choices, relic, potion, kind: b.kind };
  run.screen = 'reward';
  return true;
}

export function gainRelic(run, id) {
  run.relics.push(id);
  if (id === 'heart2') { run.maxHp += 10; run.hp = Math.min(run.maxHp, run.hp + 10); }
  if (id === 'flask') gainPotion(run, randomPotion(run));
  run.log.push('Relic gained: ' + RELICS[id].name + '.');
}

export function enterNode(run, node) {
  run.node = node.id;
  run.floor = node.col;
  node.done = true;
  run.message = '';
  if (node.kind === 'battle' || node.kind === 'elite' || node.kind === 'boss') startBattle(run, node.kind);
  else if (node.kind === 'rest') run.screen = 'rest';
  else if (node.kind === 'shop') {
    const pool = shuffle(run, [...REWARD_POOL]);
    const discount = run.relics.includes('key') ? 0.8 : 1;
    run.shop = {
      cards: pool.slice(0, 4).map((id) => ({ card: mkCard(id), price: Math.round((45 + CARDS[id].cost * 25) * discount), sold: false })),
      relic: (() => { const u = Object.keys(RELICS).filter((r) => !run.relics.includes(r));
        return u.length ? { id: u[Math.floor(run.rng() * u.length)], price: Math.round(150 * discount), sold: false } : null; })(),
      removePrice: Math.round(75 * discount), removed: false,
      potion: { id: randomPotion(run), price: Math.round(48 * discount), sold: false },
    };
    run.screen = 'shop';
  } else if (node.kind === 'event') {
    const roll = run.rng();
    run.event = roll < 0.36
      ? { title: 'A Drowned Shrine', body: 'Coins glint under black water. Something glints back.',
          options: [{ label: 'Dive for the coins (+60 gold, lose 8 HP)', fx: 'dive' },
                    { label: 'Light a candle (heal 12)', fx: 'candle' }] }
      : roll < 0.7
      ? { title: 'The Tolling Door', body: 'A door with no handle, only a slot shaped like a card.',
          options: [{ label: 'Feed it a random card (gain a relic)', fx: 'feed' },
                    { label: 'Walk away', fx: 'leave' }] }
      : { title: 'The Alchemist\'s Raft', body: 'A hooded figure poles a raft of stoppered bottles. "One for the road, keeper?"',
          options: [{ label: 'Buy a mystery flask (40 gold, gain a potion)', fx: 'flask' },
                    { label: 'Trade blood for light (lose 6 HP, upgrade a card)', fx: 'bloodlight' }] };
    run.screen = 'event';
  }
}

export function applyEvent(run, fx) {
  if (fx === 'dive') { run.gold += 60; run.hp = Math.max(1, run.hp - 8); }
  if (fx === 'candle') run.hp = Math.min(run.maxHp, run.hp + 12);
  if (fx === 'feed' && run.deck.length > 5) {
    run.deck.splice(Math.floor(run.rng() * run.deck.length), 1);
    const u = Object.keys(RELICS).filter((r) => !run.relics.includes(r));
    if (u.length) gainRelic(run, u[Math.floor(run.rng() * u.length)]);
  }
  if (fx === 'flask') {
    if (run.gold >= 40 && gainPotion(run, randomPotion(run))) run.gold -= 40;
    else run.message = run.gold < 40 ? 'Not enough gold for the flask.' : 'Your potion belt is full.';
  }
  if (fx === 'bloodlight') {
    run.hp = Math.max(1, run.hp - 6);
    const plain = run.deck.filter((c) => !c.up);
    if (plain.length) { const c = plain[Math.floor(run.rng() * plain.length)]; c.up = true; run.log.push('Upgraded ' + CARDS[c.id].name + '.'); }
  }
  run.screen = 'map';
}
