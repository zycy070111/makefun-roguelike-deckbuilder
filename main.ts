// Embervault — an original roguelike deckbuilder (Node 22, standard
// library only).
//
// The game is this directory's game/ folder: plain static files a
// desktop browser loads offline (game/index.html plus its ES modules,
// no library, no network request). You are the last lantern-keeper
// descending a flooded vault: choose a path across a 9-room map
// (battle / elite / rest / shop / event / boss), fight card battles
// with a visible hand, a 3-Energy counter, Block, Burn/Weak/Vulnerable
// and telegraphed enemy intents (with an incoming-damage warning and
// per-card damage previews), draft rarity-weighted cards after every
// victory, carry two potions, collect relics from elites, and face the
// First Keeper. 24 upgradeable cards, 10 relics, 10 enemy types,
// 5 potions, seeded runs (?seed=).
//
// This program hands the entry in: it copies game/ and screenshots/ to
// /output and writes /output/dossier.json with the vendored make.fun
// library. Screenshots are real renders of the game's own render()
// code (tools/record-shots.mjs + tools/rasterize-shots.py; the same
// states open in a browser at game/index.html?shot=battle|map|reward|boss).
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import {
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Stage the hand-in tree: the game, its screenshots, then the dossier
// describing both. The copy happens before the dossier is built because
// buildDossier inspects the staged tree, not the source tree.
mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

// The scorer's own caps (reference/gate.json): only text_max_bytes
// shapes the bytes; the others refuse an entry the scorer would refuse
// (more than 4 screenshots or one over 256 KiB; more than 993 files in
// game/ or 48 MiB of game files in all, or a path under game/ over
// 1000 bytes — game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print every one, each path
  // with the cap it is over, and exit 1. The grader keeps a run's output
  // from you, so a local run (above) is where you read this before you
  // submit.
  console.error(refusalReport(outDir, 'game', caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals -----------------------------------------------------
// This block is the same in every make.fun game and app kit's main.ts: it
// re-walks the staged tree the way buildDossier does, but collects every
// refusal instead of stopping at the first, so one local run shows the
// whole fix-list. It reads only directory listings and each screenshot's
// first 8 bytes.

interface TreeFile {
  path: string;
  bytes: number;
}

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line
 * each: a cap (`dossier cap:`) with the path over it and what was
 * measured, or another rule a file breaks (`dossier:`). `root` is the
 * directory the kit hands in, game or app.
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const fmt = (v: number): string => v.toLocaleString('en-US');
  const capValue = (
    k: 'max_files' | 'max_bytes' | 'path_max_bytes',
  ): number | undefined =>
    (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];

  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const listing = (path: string, shown: string) => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  collectTreeRefusals();
  collectScreenshotRefusals();
  return found;

  /** Walk root/ as buildDossier walks it: every entry counts, sizes sum. */
  function collectTreeRefusals(): void {
    const treeDir = join(dir, root);
    const maxEntries = capValue('max_files') ?? Infinity;
    const maxTreeBytes = capValue('max_bytes') ?? Infinity;
    const maxPathBytes = capValue('path_max_bytes') ?? GAME_PATH_MAX_BYTES;

    if (!isDirectory(treeDir)) {
      found.push(
        `dossier: ${root}/ is missing or not a directory `
        + `(it is a directory of static files, its index.html at its root)`,
      );
      return;
    }

    const files: TreeFile[] = [];
    const directories: string[] = [];
    const longPaths: string[] = [];
    // Entries under each top-level name: where an over-cap count comes from.
    const underTop = new Map<string, number>();
    let entries = 0;

    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      const shown = rel === '' ? `${root}/` : `${root}/${rel}/`;
      for (const entry of listing(rel === '' ? treeDir : join(treeDir, rel), shown)) {
        const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPathBytes) {
          longPaths.push(
            `dossier cap: ${root}/${path} is a path of ${fmt(pathBytes)} bytes `
            + `(max ${fmt(maxPathBytes)})`,
          );
        }
        entries++;
        const top = path.split('/')[0]!;
        const stat = lstatSync(join(treeDir, path));
        if (stat.isDirectory()) {
          directories.push(path);
          stack.push(path);
        } else if (stat.isFile()) {
          files.push({ path, bytes: stat.size });
        } else {
          found.push(
            `dossier: ${root}/${path} is a symbolic link or special file `
            + `(${root}/ holds plain files and directories only)`,
          );
        }
        if (rel !== '') underTop.set(top, (underTop.get(top) ?? 0) + 1);
      }
    }

    found.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) {
      found.push(
        `dossier cap: ... and ${fmt(longPaths.length - 5)} more paths under `
        + `${root}/ over ${fmt(maxPathBytes)} bytes`,
      );
    }

    if (entries > maxEntries) {
      const most = [...underTop]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([top, count]) => `${root}/${top}/ (${fmt(count)})`);
      found.push(
        `dossier cap: ${root}/ has ${fmt(entries)} files and directories `
        + `(max ${fmt(maxEntries)})`
        + (most.length > 0 ? `; the most in ${most.join(', ')}` : ''),
      );
    }

    const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
    if (totalBytes > maxTreeBytes) {
      const largest = [...files]
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 3)
        .map((f) => `${root}/${f.path} (${fmt(f.bytes)} bytes)`);
      found.push(
        `dossier cap: ${root}/'s files come to ${fmt(totalBytes)} bytes `
        + `(max ${fmt(maxTreeBytes)}); the largest: ${largest.join(', ')}`,
      );
    }

    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) {
      found.push(`dossier: ${root}/index.html is a directory, not the page`);
    } else if (index === undefined) {
      found.push(
        `dossier: ${root}/index.html is missing `
        + `(the page a browser opens, at ${root}/'s root)`,
      );
    } else if (index.bytes > INDEX_HTML_MAX_BYTES) {
      found.push(
        `dossier cap: ${root}/index.html is ${fmt(index.bytes)} bytes `
        + `(max ${fmt(INDEX_HTML_MAX_BYTES)})`,
      );
    }
  }

  /** screenshots/: plain non-dot files in name order, as buildDossier reads. */
  function collectScreenshotRefusals(): void {
    const shotsDir = join(dir, 'screenshots');
    const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
    const maxShotBytes = Math.min(
      caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES,
      DOSSIER_MAX_BYTES,
    );

    if (!isDirectory(shotsDir)) {
      found.push(
        'dossier: screenshots/ is missing or not a directory '
        + '(it holds your PNG or JPEG screenshots, the first by name the cover)',
      );
      return;
    }

    const shots = listing(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) {
      found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    }
    if (shots.length > maxShots) {
      found.push(
        `dossier cap: screenshots/ has ${fmt(shots.length)} files `
        + `(max ${fmt(maxShots)}): ${shots.join(', ')}`,
      );
    }

    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        found.push(
          `dossier: screenshots/${name}: a name is letters, digits and . _ -, `
          + `1 to 128 characters, not starting with . or -`,
        );
      }
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) {
        found.push(
          `dossier cap: screenshots/${name} is ${fmt(bytes)} bytes `
          + `(max ${fmt(maxShotBytes)})`,
        );
      }
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      const isPng = head.equals(pngMagic);
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!isPng && !isJpeg) {
        found.push(
          `dossier: screenshots/${name} is neither a PNG nor a JPEG `
          + `(screenshots/ holds only the images: keep a file such as shots.json beside it)`,
        );
      }
    }
  }
}

/**
 * What main.ts prints on stderr when buildDossier refuses: every refusal
 * dossierRefusals finds, then buildDossier's own words.
 */
function refusalReport(
  dir: string,
  root: 'game' | 'app',
  caps: DossierCaps,
  err: Error,
): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below
    // still name what it refused.
  }
  if (found.length === 0) {
    return `main.ts: no dossier.json written: ${err.message}`;
  }
  const reasonCount = found.length === 1 ? '1 reason' : `${found.length} reasons`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${reasonCount}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
