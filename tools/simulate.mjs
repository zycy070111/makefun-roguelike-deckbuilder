// Headless balance check: a greedy bot plays full runs through the real engine.
// The bot drinks potions the way a player would (Fire Flask for a kill, Stonebrew
// when a big intent would get through, Mending Draught when hurt), so the win rate
// reflects the potion belt instead of pretending it does not exist.
import { newRun, reachable, enterNode, playCard, endTurn, applyEvent, cardDef, usePotion, incomingDamage } from '../game/src/engine.js';

function drinkWisely(run) {
  const b = run.battle;
  for (let i = run.potions.length - 1; i >= 0; i--) {
    const id = run.potions[i];
    const weakest = b.enemies.map((e, j) => [e.dead ? 1e9 : e.hp + e.block, j]).sort((a, z) => a[0] - z[0])[0];
    if (id === 'fire' && weakest[0] <= 20) usePotion(run, i, weakest[1]);
    else if (id === 'block' && incomingDamage(run) - b.block >= 12) usePotion(run, i);
    else if (id === 'heal' && run.hp <= run.maxHp - 18) usePotion(run, i);
    else if ((id === 'energy' || id === 'swift') && b.hand.length <= 2) usePotion(run, i);
    if (run.screen !== 'battle') return;
  }
}

function playBattle(run) {
  let guard = 0;
  while (run.screen === 'battle' && guard++ < 200) {
    const b = run.battle;
    drinkWisely(run);
    if (run.screen !== 'battle') break;
    let acted = true;
    while (acted && run.screen === 'battle') {
      acted = false;
      // play the most expensive affordable card first, targeting the weakest enemy
      const order = b.hand.map((c, i) => [cardDef(c).cost, i]).sort((a, z) => z[0] - a[0]);
      for (const [, i] of order) {
        const target = b.enemies.map((e, j) => [e.dead ? 1e9 : e.hp, j]).sort((a, z) => a[0] - z[0])[0][1];
        if (playCard(run, i, target)) { acted = true; break; }
      }
    }
    if (run.screen === 'battle') endTurn(run);
  }
}
let wins = 0, deaths = 0, floors = 0;
for (let seed = 1; seed <= 60; seed++) {
  const run = newRun(seed * 7919);
  let guard = 0;
  while (!['victory', 'dead'].includes(run.screen) && guard++ < 100) {
    if (run.screen === 'map') {
      const opts = reachable(run);
      const pref = run.hp < 30 ? ['rest', 'shop', 'battle', 'event', 'elite', 'boss'] : ['elite', 'battle', 'shop', 'event', 'rest', 'boss'];
      opts.sort((a, b) => pref.indexOf(a.kind) - pref.indexOf(b.kind));
      enterNode(run, opts[0]);
    } else if (run.screen === 'battle') playBattle(run);
    else if (run.screen === 'reward') { run.deck.push(run.reward.choices[0]); run.screen = 'map'; run.battle = null; }
    else if (run.screen === 'rest') {
      if (run.hp < run.maxHp * 0.6) run.hp = Math.min(run.maxHp, run.hp + 22);
      else { const p = run.deck.find((c) => !c.up); if (p) p.up = true; }
      run.screen = 'map';
    } else if (run.screen === 'shop') {
      const item = run.shop.cards.find((c) => run.gold >= c.price);
      if (item) { run.gold -= item.price; run.deck.push(item.card); }
      run.screen = 'map';
    } else if (run.screen === 'event') applyEvent(run, run.event.options[0].fx);
    else break;
  }
  floors += run.floor;
  if (run.screen === 'victory') wins++; else if (run.screen === 'dead') deaths++;
  else console.log('seed', seed, 'stuck at', run.screen, 'floor', run.floor);
}
console.log(`60 greedy-bot runs: ${wins} victories, ${deaths} deaths, avg final floor ${(floors / 60).toFixed(1)}`);
