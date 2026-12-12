// Headless balance check: a greedy bot plays full runs through the real
// engine (no rendering, no input layer), so tuning changes can be
// judged by win rate instead of vibes.
//
// The bot is deliberately simple but not stupid:
//   * potions are drunk the way a player would — Fire Flask for a kill,
//     Stonebrew when a big intent would get through, Mending Draught
//     when hurt, draw/Energy flasks when the hand runs dry — so the win
//     rate reflects the potion belt instead of pretending it is absent;
//   * in battle it plays the most expensive affordable card first,
//     always into the weakest enemy;
//   * on the map it hunts elites while healthy and limps to rest sites
//     when hurt;
//   * rewards always take the first offered card, shops buy the first
//     affordable card, events take the first option.
//
// 60 seeded runs (seed = i * 7919) keep results comparable between
// builds: the same vaults, the same drafts, only the rules change.

import {
  newRun, reachable, enterNode, playCard, endTurn,
  applyEvent, cardDef, usePotion, incomingDamage,
} from '../game/src/engine.js';

/** Index of the living enemy with the least effective HP (hp + Block). */
function weakestEnemyIndex(run, countBlock = true) {
  let bestIdx = 0;
  let bestScore = Infinity;
  run.battle.enemies.forEach((enemy, idx) => {
    const score = enemy.dead ? Infinity : enemy.hp + (countBlock ? enemy.block : 0);
    if (score < bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return { idx: bestIdx, effectiveHp: bestScore };
}

/**
 * Spend flasks before playing cards: a kill now can prevent an entire
 * enemy intent, and Block from Stonebrew stacks with card Block.
 * Iterates the belt backwards because usePotion splices it.
 */
function drinkWisely(run) {
  const battle = run.battle;
  for (let i = run.potions.length - 1; i >= 0; i--) {
    const id = run.potions[i];
    const weakest = weakestEnemyIndex(run);
    if (id === 'fire' && weakest.effectiveHp <= 20) {
      usePotion(run, i, weakest.idx);
    } else if (id === 'block' && incomingDamage(run) - battle.block >= 12) {
      usePotion(run, i);
    } else if (id === 'heal' && run.hp <= run.maxHp - 18) {
      usePotion(run, i);
    } else if ((id === 'energy' || id === 'swift') && battle.hand.length <= 2) {
      usePotion(run, i);
    }
    if (run.screen !== 'battle') return; // flask ended the fight
  }
}

/** Play one battle to completion: drink, spend Energy greedily, end turn. */
function playBattle(run) {
  let guard = 0;
  while (run.screen === 'battle' && guard++ < 200) {
    const battle = run.battle;
    drinkWisely(run);
    if (run.screen !== 'battle') break;

    let acted = true;
    while (acted && run.screen === 'battle') {
      acted = false;
      // Most expensive affordable card first: big cards are usually the
      // ones that change the fight, and Energy does not carry over.
      const order = battle.hand
        .map((card, idx) => ({ cost: cardDef(card).cost, idx }))
        .sort((a, z) => z.cost - a.cost);
      for (const { idx } of order) {
        const target = weakestEnemyIndex(run, false).idx;
        if (playCard(run, idx, target)) {
          acted = true;
          break; // hand indices shifted; re-sort from scratch
        }
      }
    }
    if (run.screen === 'battle') endTurn(run);
  }
}

/** Map routing: elites while healthy, safety while hurt. */
function chooseNode(run) {
  const options = reachable(run);
  const preference = run.hp < 30
    ? ['rest', 'shop', 'battle', 'event', 'elite', 'boss']
    : ['elite', 'battle', 'shop', 'event', 'rest', 'boss'];
  options.sort((a, b) => preference.indexOf(a.kind) - preference.indexOf(b.kind));
  return options[0];
}

/** Resolve whichever non-battle screen the run is sitting on. */
function resolveRoom(run) {
  switch (run.screen) {
    case 'map':
      enterNode(run, chooseNode(run));
      break;
    case 'battle':
      playBattle(run);
      break;
    case 'reward':
      run.deck.push(run.reward.choices[0]);
      run.screen = 'map';
      run.battle = null;
      break;
    case 'rest':
      if (run.hp < run.maxHp * 0.6) {
        run.hp = Math.min(run.maxHp, run.hp + 22);
      } else {
        const plain = run.deck.find((c) => !c.up);
        if (plain) plain.up = true;
      }
      run.screen = 'map';
      break;
    case 'shop': {
      const item = run.shop.cards.find((c) => run.gold >= c.price);
      if (item) {
        run.gold -= item.price;
        run.deck.push(item.card);
      }
      run.screen = 'map';
      break;
    }
    case 'event':
      applyEvent(run, run.event.options[0].fx);
      break;
    default:
      return false; // unknown screen: caller reports the stuck run
  }
  return true;
}

function playRun(seed) {
  const run = newRun(seed);
  let guard = 0;
  while (run.screen !== 'victory' && run.screen !== 'dead' && guard++ < 100) {
    if (!resolveRoom(run)) break;
  }
  return run;
}

// --- the sweep ---------------------------------------------------------------

const RUN_COUNT = 60;
let victories = 0;
let deaths = 0;
let totalFinalFloor = 0;

for (let i = 1; i <= RUN_COUNT; i++) {
  const run = playRun(i * 7919);
  totalFinalFloor += run.floor;
  if (run.screen === 'victory') victories++;
  else if (run.screen === 'dead') deaths++;
  else console.log('seed', i, 'stuck at', run.screen, 'floor', run.floor);
}

console.log(
  `${RUN_COUNT} greedy-bot runs: ${victories} victories, ${deaths} deaths, `
  + `avg final floor ${(totalFinalFloor / RUN_COUNT).toFixed(1)}`,
);
