// Hot corners (lib/cornersSpec.js): which squares listen, on one and on two monitors.
import {ACTIONS, CORNERS, cornerPixel, hotZones, isCorner} from '../extension/gnomac@nayzer974.github.io/lib/cornersSpec.js';

let failed = 0;
const check = (label, cond, detail = '') => {
    console.log(`${cond ? 'ok  ' : 'FAIL'} corners: ${label}${cond ? '' : ` ${detail}`}`);
    if (!cond)
        failed++;
};

const one = [{x: 0, y: 0, width: 1920, height: 1080}];
const none = Object.fromEntries(CORNERS.map(c => [c, 'none']));
check('nothing assigned, nothing listens', hotZones(one, 0, none).length === 0);
const zones = hotZones(one, 0, {...none, 'top-left': 'desktop', 'bottom-right': 'notifications'});
check('one square per assigned corner', zones.length === 2, JSON.stringify(zones));
check('the top left square starts at the origin', zones[0].x === 0 && zones[0].y === 0, JSON.stringify(zones[0]));
check('the bottom right one ends at the last pixel', zones[1].x + zones[1].width === 1920 && zones[1].y + zones[1].height === 1080, JSON.stringify(zones[1]));
check('an unknown action is ignored', hotZones(one, 0, {...none, 'top-left': 'explode'}).length === 0);
check('the corner pixels', JSON.stringify(cornerPixel(one[0], 'bottom-left')) === '{"x":0,"y":1079}');

// a second monitor to the right, same height: the shared edge of the second one is no corner, the primary keeps all four
const two = [...one, {x: 1920, y: 0, width: 1280, height: 1080}];
check('the primary keeps its corners beside another monitor', isCorner(two, 0, 0, 'top-right'));
check('the second monitor has no corner against the first', !isCorner(two, 0, 1, 'top-left') && !isCorner(two, 0, 1, 'bottom-left'));
check('it keeps its outer ones', isCorner(two, 0, 1, 'top-right') && isCorner(two, 0, 1, 'bottom-right'));
// a monitor above: its bottom corners touch the one below
const stacked = [{x: 0, y: 1080, width: 1920, height: 1080}, {x: 0, y: 0, width: 1920, height: 1080}];
check('a monitor above has no bottom corners', !isCorner(stacked, 0, 1, 'bottom-left') && !isCorner(stacked, 0, 1, 'bottom-right') && isCorner(stacked, 0, 1, 'top-left'));
check('two monitors, one corner assigned: two squares', hotZones(two, 0, {...none, 'top-right': 'lock'}).length === 2);
check('the choices begin with none', ACTIONS[0] === 'none');

console.log(failed ? `${failed} check(s) FAILED` : 'all corner checks passed');
process.exit(failed ? 1 : 0);
