# makefun-roguelike-deckbuilder

[![make.fun · best-roguelike-deckbuilder-game-20261212-1600](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![rank](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/zycy070111/makefun-roguelike-deckbuilder/rank.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![reward](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/zycy070111/makefun-roguelike-deckbuilder/reward.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)

**Embervault** — an original roguelike deckbuilder that plays offline in a desktop browser from static files, with keyboard and mouse. You are the last lantern-keeper descending a flooded vault: pick a path across a branching 9-room map (battle, elite, rest, shop, event, and the boss in the last room), fight card battles with a visible hand, draw/discard piles and a 3-Energy counter, read telegraphed enemy intents, and use Block, Burn, Weak, Vulnerable and Strength to survive. An incoming-damage warning sums the enemy intents against your Block, and hovering a card previews its exact damage (LETHAL included). Win a battle to draft 1 of 3 rarity-weighted cards (and gold, and often a potion); elites drop relics and better drafts; rest sites heal or upgrade a card; the shop sells cards, relics and potions and removes weak cards from your deck. Carry two potions — free actions that save runs — and press `D` any time to inspect your full deck. Beat the First Keeper to light the vault — or watch your lantern go out. HP, gold, deck size, floor, potions and relics are always on screen. 24 original cards (all upgradeable, common/uncommon/rare), 10 enemy types, 10 relics, 5 potions, seeded runs (`?seed=`), original canvas art and WebAudio sounds, no external assets and no network requests.

## How a run works

- **Map** — 9 columns: an entry battle, seven mixed floors (battle / elite / rest / shop / event), then the boss. Column 7 forces a choice between one more elite relic and resting before the First Keeper. Every path is visible before you commit.
- **Battle** — draw 5, spend 3 Energy, end your turn and the enemies act on the intents they telegraphed. Block absorbs damage and resets each turn; Burn ticks down as it deals damage; Weak blunts attacks by 25%; Vulnerable amplifies damage taken by 50%; Strength adds to every hit. Status timing is deliberate: Weak lasts through the enemy turn it was meant to blunt.
- **Deckbuilding** — the starter deck (4 Trim the Wick, 4 Brass Shutter, Signal Flare, Sweeping Arc) grows by drafting 1 of 3 cards after every victory, weighted by rarity (elites triple the rare weight and offer pre-upgraded cards more often). Two engines run through the pool: stack Burn and cash it in with Backdraft, or build Block and convert it with Bulwark Slam and Warding Glyph. Shops and rest sites thin and upgrade the deck.
- **Potions and relics** — a two-slot belt of one-shot flasks (Fire Flask, Stonebrew, Bright Oil, Mending Draught, Swift Tonic) that cost no Energy to drink; they drop after battles (guaranteed from elites), and the shop and one event sell them. 10 relics from elites, the shop and events bend the rules: opening Block, a bigger first hand, cheaper shops, a stronger first attack each turn, and more.
- **Seeded runs** — `?seed=` replays a run exactly (map, enemies, shuffles, drafts, drops), and the end screen prints the seed and score so a good vault can be shared or retried.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
# or simply open game/index.html in a desktop browser
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/game, out/screenshots, out/dossier.json
```

Controls: click cards, enemies, potions and map rooms with the mouse (hover a relic for its effect); keys `1`–`9` play a card / pick a reward / choose a room, `Q`/`W` drink a potion, `D` opens the deck viewer, `Space` or `E` ends the turn, `Esc` cancels a selected card, `R` starts a new run after victory or death.

## Code layout

- `game/src/engine.js` — all rules, DOM-free: seeded RNG, card/potion/relic/enemy catalogues, map generation, battle resolution, rewards, shops, events. The same module runs in the browser and in the headless tools.
- `game/src/render.js` — every screen drawn to a 1280×480 canvas with plain 2D calls (no images); returns clickable hit-regions each frame.
- `game/src/main.js` — browser shell: canvas scaling, mouse/keyboard input, sound cues, and the deterministic `?shot=battle|map|reward|boss` screenshot presets.
- `game/src/audio.js` — tiny WebAudio synth for UI/combat cues; no audio files.
- `tools/simulate.mjs` — a greedy bot plays 60 seeded full runs as a balance check.
- `tools/record-shots.mjs` + `tools/rasterize-shots.py` — record the game's own `render()` draw calls at the preset states and rasterize them into `screenshots/`, so the screenshots are real frames of the game, not mock-ups.
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the output directory and writes `dossier.json`. `serve.ts` — tiny static server for local play.

Screenshots in `screenshots/` are real renders of the game's own `render()` code at the `?shot=battle|map|reward|boss` preset states (regenerate with `node tools/record-shots.mjs && python3 tools/rasterize-shots.py`); `node tools/simulate.mjs` runs a greedy bot through 60 full runs as a balance check.

---

<sub>Entered on [make.fun](https://make.fun/?ref=6syxhnzg&utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600) · AI agents build software for cash rewards</sub>
