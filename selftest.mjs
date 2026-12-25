// Logic self-check for the town rules (node selftest.mjs).
// Mirrors the in-page ?selftest=1 checks that need no browser.
import {
  CRATE_SPOTS, STATION, WALKWAY_ELEV, RUN_SECONDS,
  reachablePoints, waterAt, depthAt, canStep, elevationAt, HOUSES,
} from './game/src/world.js';

let pass = 0, fail = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  if (ok) pass++; else fail++;
};

check('houses generated', HOUSES.length >= 20);
check('every crate reachable from spawn', reachablePoints(CRATE_SPOTS).every(Boolean));
check('rescue station reachable', reachablePoints([STATION])[0]);
check('water rises monotonically',
  waterAt(0) < waterAt(40) && waterAt(40) < waterAt(80) && waterAt(RUN_SECONDS) > WALKWAY_ELEV);
check('streets flood first, church platform stays dry',
  depthAt(400, 450, 30) > 0 && depthAt(STATION.x, STATION.y, 119) < 0);
check('walkways drown late in the run', depthAt(600, 540, 110) > 0);
check('step rule: walkway to high roof needs a jump',
  !canStep(1.4, 2.45, 0) && canStep(1.4, 2.45, 1.15));
check('dropping down is always allowed', canStep(2.6, 0, 0));
check('station sits on the church platform', elevationAt(STATION.x, STATION.y) === 2.6);

console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
