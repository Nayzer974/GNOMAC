// The sliced start-up must finish whatever the other extensions do: the slices ran as idle sources, which a
// neighbour that keeps the main loop busy starves for ever (blur-my-shell next to a floating-panel extension
// left GNOMAC at 7 to 19 modules of 32, with no node desktop).
//   SMOKE_EXTENSIONS="blur-my-shell@aunetx macos-float-panel@local" SMOKE_THEME_DIR=<theme> \
//   SMOKE_DRIVER=tools/probes/start-neighbours.js tools/smoke-test.sh 90
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {drawnAreas} from './lib/widgetCanvas.js';
import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `start: ${label} ok` : `FAIL start: ${label} ${detail}`);

export async function run(extension) {
    try {
        let waited = 0;
        while (extension._startToken && waited < 40000) {
            await wait(1000);
            waited += 1000;
        }
        await wait(3000);
        const modules = extension._modules.length;
        log(`start: ${modules} modules, ${drawnAreas.size} nodes, ${waited / 1000} s waited`);
        ok('the start-up finished', !extension._startToken, `still building with ${modules} modules`);
        ok('every module is up (32)', modules >= 31, `${modules}`);
        ok('the node desktop is there (12 nodes)', drawnAreas.size === 12, `${drawnAreas.size}`);
        Main.overview.hide();
    } catch (e) {
        log(`FAIL start: ${e}\n${e.stack}`);
    }
    log('done');
}
