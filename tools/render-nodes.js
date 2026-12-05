// Draws the nodes of lib/nodePanels.js with the MOCK-UP's example values (plain gjs,
// no shell) into PNG files, to compare them with the mock-up image:
//
//   XDG_DATA_HOME=<folder with fonts/Oxanium*.ttf> gjs -m tools/render-nodes.js <out-dir> [golden.json]
//
// golden.json (written by docs/concept-v3/make_all.py) gives the matrix codes the
// mock-up drew, so the two pictures hold the same characters.
import Cairo from 'cairo';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {NodeCanvas} from '../extension/gnomac@nayzer974.github.io/lib/nodeCanvas.js';
import {MOCK, drawCalendar, drawClock, drawCore, drawDisk, drawMedia, drawMessages, drawNetwork, drawPower, drawProcesses, drawReminders, drawSecurity, drawWeather} from '../extension/gnomac@nayzer974.github.io/lib/nodePanels.js';

const COLORS = {void: '#060708', graph: '#111315', red: '#E50925', neon: '#FF263F', ink: '#E8E5DF', steel: '#777D80', empty: '#2b2f32', redLight: '#ff6b7a'};
const [outDir, goldenPath] = ARGV;
if (!outDir) {
    printerr('usage: gjs -m tools/render-nodes.js <out-dir> [golden.json]');
    imports.system.exit(2);
}
const golden = goldenPath ? JSON.parse(new TextDecoder().decode(GLib.file_get_contents(goldenPath)[1])) : {};
const core = {...MOCK.core, codes: golden.coreCodes ?? Array.from({length: 20}, () => '1C')};

// One node, drawn at the mock-up's own coordinates into a picture of its own size
// (+ the depth of the face behind it), on the desktop's black.
function render(name, w, h, draw) {
    const depth = 12;
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, w + depth, h + depth);
    const cr = new Cairo.Context(surface);
    cr.setSourceRGBA(0.039, 0.0196, 0.031, 1);
    cr.paint();
    draw(new NodeCanvas(cr, COLORS), 0, 0, w, h);
    surface.writeToPNG(`${outDir}/golden-${name}.png`);
    cr.$dispose();
    print(`wrote golden-${name}.png`);
}
render('core', 478, 478, (c, x, y, w, h) => drawCore(c, core, x, y, w, h));
render('media', 642, 150, (c, x, y, w, h) => drawMedia(c, MOCK.media, x, y, w, h));
render('calendar', 642, 314, (c, x, y, w, h) => drawCalendar(c, MOCK.calendar, x, y, w, h));
render('clock', 314, 314, (c, x, y, w, h) => drawClock(c, MOCK.clock, x, y, w, h));
render('power', 314, 150, (c, x, y, w, h) => drawPower(c, MOCK.power, x, y, w, h));
render('weather', 314, 150, (c, x, y, w, h) => drawWeather(c, MOCK.weather, x, y, w, h));
render('messages', 478, 150, (c, x, y, w, h) => drawMessages(c, MOCK.messages, x, y, w, h));
render('reminders', 314, 150, (c, x, y, w, h) => drawReminders(c, MOCK.reminders, x, y, w, h));
render('security', 314, 150, (c, x, y, w, h) => drawSecurity(c, MOCK.security, x, y, w, h));
render('network', 478, 150, (c, x, y, w, h) => drawNetwork(c, MOCK.network, x, y, w, h));
render('processes', 314, 150, (c, x, y, w, h) => drawProcesses(c, MOCK.processes, x, y, w, h));
render('disk', 314, 150, (c, x, y, w, h) => drawDisk(c, MOCK.disk, x, y, w, h));
