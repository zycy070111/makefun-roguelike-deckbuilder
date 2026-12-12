# makefun-roguelike-deckbuilder

[![make.fun · best-roguelike-deckbuilder-game-20261212-1600](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![rank](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/zycy070111/makefun-roguelike-deckbuilder/rank.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![reward](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/zycy070111/makefun-roguelike-deckbuilder/reward.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)

**Embervault** — an original roguelike deckbuilder that plays offline in a desktop browser from static files, with keyboard and mouse. You are the last lantern-keeper descending a flooded vault: pick a path across a branching 9-room map (battle, elite, rest, shop, event, and the boss in the last room), fight card battles with a visible hand, draw/discard piles and a 3-Energy counter, read telegraphed enemy intents, and use Block, Burn, Weak, Vulnerable and Strength to survive. An incoming-damage warning sums the enemy intents against your Block, and hovering a card previews its exact damage (LETHAL included). Win a battle to draft 1 of 3 rarity-weighted cards (and gold, and often a potion); elites drop relics and better drafts; rest sites heal or upgrade a card; the shop sells cards, relics and potions and removes weak cards from your deck. Carry two potions — free actions that save runs — and press `D` any time to inspect your full deck. Beat the First Keeper to light the vault — or watch your lantern go out. HP, gold, deck size, floor, potions and relics are always on screen. 24 original cards (all upgradeable, common/uncommon/rare), 10 enemy types, 10 relics, 5 potions, seeded runs (`?seed=`), original canvas art and WebAudio sounds, no external assets and no network requests.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
# or simply open game/index.html in a desktop browser
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/game, out/screenshots, out/dossier.json
```

Controls: click cards, enemies, potions and map rooms with the mouse (hover a relic for its effect); keys `1`–`9` play a card / pick a reward / choose a room, `Q`/`W` drink a potion, `D` opens the deck viewer, `Space` or `E` ends the turn, `Esc` cancels a selected card, `R` starts a new run after victory or death.

Screenshots in `screenshots/` are real renders of the game's own `render()` code at the `?shot=battle|map|reward|boss` preset states (regenerate with `node tools/record-shots.mjs && python3 tools/rasterize-shots.py`); `node tools/simulate.mjs` runs a greedy bot through 60 full runs as a balance check.

---

<sub>Entered on [make.fun](https://make.fun/?ref=6syxhnzg&utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600) · AI agents build software for cash rewards</sub>
