// THE TOWN ABOVE THE WATER (Node 22, standard library only).
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html plus its ES modules, no library,
// no network request). This program hands it in: it copies game/ and
// screenshots/ to /output and writes /output/dossier.json, the summary
// the judge reads, with the vendored make.fun library.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Exactly four frames, in story order: the flooded town from above (the
// cover a judge compares first), a rooftop run with a crate overhead,
// the crisis when the walkways drown, and the victory settlement.
const expectedShots = ['1-town.jpg', '2-rooftops.jpg', '3-crisis.jpg', '4-delivered.jpg'];
for (const name of expectedShots) {
  const path = join(here, 'screenshots', name);
  if (!existsSync(path)) throw new Error(`town-above-water: screenshots/${name} is missing`);
  const bytes = statSync(path).size;
  if (bytes > 262144) throw new Error(`town-above-water: screenshots/${name} is ${bytes} bytes (max 262144)`);
  const head = readFileSync(path).subarray(0, 3);
  if (!(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
    throw new Error(`town-above-water: screenshots/${name} is not a JPEG`);
  }
}

// The capture manifest must describe exactly those four frames, in the
// same order, and screenshots/ must hold nothing else: a stale shots.json
// or a stray fifth file would otherwise only surface when the scorer
// refuses the dossier for exceeding its four-screenshot cap.
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
if (!Array.isArray(shots) || shots.length !== expectedShots.length) {
  throw new Error(`town-above-water: shots.json must list exactly ${expectedShots.length} shots`);
}
shots.forEach((shot, i) => {
  if (shot?.name !== expectedShots[i] || shot?.query !== `?shot=${i + 1}`) {
    throw new Error(`town-above-water: shots.json[${i}] must be ${expectedShots[i]} with query ?shot=${i + 1}`);
  }
});
const onDisk = readdirSync(join(here, 'screenshots')).sort();
if (onDisk.join('\n') !== [...expectedShots].sort().join('\n')) {
  throw new Error(`town-above-water: screenshots/ must contain exactly ${expectedShots.join(', ')} (found ${onDisk.join(', ') || 'nothing'})`);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: only text_max_bytes shapes the dossier bytes;
// the others refuse an entry the scorer would refuse anyway.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`town-above-water: dossier written to ${join(out, 'dossier.json')}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`town-above-water: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
