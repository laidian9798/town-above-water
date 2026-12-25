# THE TOWN ABOVE THE WATER

[![make.fun bounty](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/laidian9798/town-above-water/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/laidian9798/town-above-water/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)

The river came up in the night. The streets of St. Brine are canals now,
the red roofs are islands, plank walkways stitch the blocks together —
and five supply crates are drifting away in the rain. You are the runner
in the yellow raincoat. Cross the whole flooded town, fish the crates
out, and carry them up the church steps to the **rescue station under
the spire** before the water takes the low routes, and then you.

## How to play

| Key | Action |
| --- | --- |
| `WASD` / `←↑↓→` | run — roofs, walkways, market square, harbour edge |
| `SPACE` | jump — scramble from planks up onto rooftops |
| `E` | pick up a supply crate · deliver it at the spire ✚ |
| `M` | big map of the town, with every crate and landmark |
| Mouse wheel | zoom the camera |
| Click | drop a brass route marker and follow the dashed line |
| `R` | restart · `N` mute · `ENTER` start |

**Win:** deliver **5 crates in 2:00**. Nine crates exist — floating on
Mill Street and Ferry Street, snagged on a walkway, waiting on the
school, bakery and library roofs, under the clock-tower bell, in the
market square, and riding a boat in the harbour — so every run picks
its own route across town.

**The water is the clock.** It rises the whole run: first the streets
are a wade, then the plank walkways go under and only the roofs are
safe, and by the end even the market square is a lake. Deep water
drains your air in five seconds. The HUD always shows crates delivered
(x/5), the countdown, and a water gauge with the walkway line marked —
plus a minimap with the pulsing spire cross, an objective arrow over
your head, and townsfolk waving from the high places.

## The town

An open world you can cross end to end: St. Brine Church and its spire
beacon, the striped market square, the clock tower whose hands creep
with the flood timer, school, bakery and library roofs, lamp-lit
drowned streets, and the harbour with its moored boats. Rain, mist,
chimney smoke, lit windows and synthesised rain-and-chime audio —
all drawn and sounded in code, no external assets, system fonts.

## Run it

Open `game/index.html` in a desktop browser — plain ES modules, canvas
2D, no network, no build step. Or serve it:

```sh
node serve.ts          # http://localhost:8080
```

Deterministic screenshot states: `?shot=1` the whole flooded town with
minimap and spire marker; `?shot=2` rooftop exploring, crate overhead;
`?shot=3` the crisis — walkways drowned, HUD red, air running out;
`?shot=4` the victory settlement. `?selftest=1` drives the real rules
headlessly (crate/station reachability, water rise, step-up rule, the
five-delivery win, drowning, timeout, wall blocking) and writes the
results into the page title.

## Structure

- `game/src/world.js` — the town itself: seeded houses, walkways,
  landmarks, crates, elevation/water/step rules, reachability search
- `game/src/main.js` — game loop, input, physics, rendering, HUD,
  minimap, screenshot states, self-test

## Entry plumbing

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with
the vendored make.fun library in `vendor/makefun-game.ts` (copied
unchanged from the official kit). It refuses to pack if any of the four
screenshots is missing, oversized or not a JPEG:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed — see `LICENSE`.
