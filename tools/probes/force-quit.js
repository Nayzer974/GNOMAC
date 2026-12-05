// Force Quit (modules/forceQuit.js) with a real application window: the shortcut opens it with the application in front
// selected, Escape closes it and gives the keyboard back, Force Quit asks once and kills the second time, and the system
// menu opens it too.
//   SMOKE_DRIVER=tools/probes/force-quit.js tools/smoke-test.sh 200
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, keyboard, log, modalState, normalWindows, openWindow, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `force-quit: ${label} ok` : `FAIL force-quit: ${label} ${detail}`);

const panel = () => Main.layoutManager.uiGroup.get_children().find(a => a.name === 'gnomac-force-quit');

export async function run(extension) {
    try {
        await wait(8000);
        Main.overview.hide();
        await wait(1000);
        const client = await openWindow();
        const window = normalWindows()[0];
        ok('an application to quit', !!window);
        const keys = keyboard();
        const press = async (...args) => {
            await keys.press(...args);
            await wait(700);
        };
        await press([Clutter.KEY_Super_L, Clutter.KEY_Alt_L], Clutter.KEY_Escape);
        const module = findModule(extension, 'ForceQuit');
        ok('Super + Alt + Escape opens it', !!panel(), `${module ? 'module there' : 'no module'}`);
        ok('with the application in front selected', module?._selected?.get_windows().includes(window), `${module?._selected?.get_name()}`);
        await shot('force-quit');
        await press([], Clutter.KEY_Escape);
        ok('Escape closes it', !panel());
        ok('and gives the keyboard back', Main.modalCount === 0, JSON.stringify(modalState()));
        await press([Clutter.KEY_Super_L, Clutter.KEY_Alt_L], Clutter.KEY_Escape);
        await press([Clutter.KEY_Super_L, Clutter.KEY_Alt_L], Clutter.KEY_Escape);
        ok('the same keys close it', !panel() && Main.modalCount === 0);
        await press([Clutter.KEY_Super_L, Clutter.KEY_Alt_L], Clutter.KEY_Escape);
        await press([], Clutter.KEY_Return);
        ok('the first Return only asks', !!panel() && module?._confirming === true && normalWindows().includes(window));
        await press([], Clutter.KEY_Return);
        await wait(1500);
        ok('the second one kills the application', normalWindows().length === 0, `${normalWindows().map(w => w.title)}`);
        ok('and the panel is gone', !panel() && Main.modalCount === 0);

        const topbar = Main.panel.statusArea['gnomac-system'];
        const item = topbar?.menu._getMenuItems().find(i => /Force|Forcer/.test(i.label?.text ?? ''));
        item?.activate(Clutter.get_current_event());
        await wait(1000);
        ok('the system menu opens it too', !!panel(), `${!!item}`);
        module?.close();
        client.force_exit();
    } catch (e) {
        log(`FAIL force-quit: ${e.message}\n${e.stack}`);
    }
    log('done');
}
