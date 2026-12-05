// Starts the node theme's console (console/gnomac-console.js) in the test shell, types a few
// commands with the virtual keyboard and takes pictures: the console must be a real terminal.
//   SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> SMOKE_DRIVER=tools/probes/console.js tools/smoke-test.sh
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {keyboard, log, normalWindows, shot, wait} from './probe-kit.js';

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(12000);
        Main.overview.hide();        // (the test session starts with the overview open)
        await wait(800);
        // The dock needs a desktop entry to know the console (the installer writes one for real).
        const apps = GLib.build_filenamev([GLib.get_user_data_dir(), 'applications']);
        GLib.mkdir_with_parents(apps, 0o755);
        GLib.file_set_contents(`${apps}/org.gnomac.Console.desktop`,
            '[Desktop Entry]\nType=Application\nName=Console\nIcon=utilities-terminal\nExec=true\nStartupWMClass=org.gnomac.Console\n');
        await wait(500);
        extension.getSettings().set_string('console-program', 'builtin');      // (kitty is the default: tools/probes/console-kitty.js)
        await wait(3000);
        const kb = keyboard();
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_Return);     // the shortcut starts the console
        for (let i = 0; i < 60 && normalWindows().length === 0; i++)
            await wait(250);
        await wait(2500);
        const win = normalWindows()[0];
        const r = win?.get_frame_rect();
        log(`console window: ${win ? `${win.get_wm_class()} at ${r.x},${r.y} ${r.width}x${r.height}` : 'NONE'}`);
        win?.activate(global.get_current_time());
        await wait(800);
        const type = async text => {
            for (const ch of text) {
                const key = ch === '\n' ? Clutter.KEY_Return : ch === ' ' ? Clutter.KEY_space : ch.codePointAt(0);
                await kb.press([], key, 30);
            }
        };
        await type('q');                                   // (the prompt wizard of a fresh fish, in the test session only)
        await wait(1500);
        await type('cd /usr/share\n');
        await wait(600);
        await type('ls --color=always | head -12\n');
        await wait(600);
        await type('echo "TEST ok" # un commentaire\n');
        await wait(600);
        await type('nope-command --option\n');
        await wait(1000);
        await shot('11a-console');
        await kb.press([Clutter.KEY_Control_L], Clutter.KEY_d);       // Ctrl+D: fish exits, the console closes
        await wait(1500);
        log(`windows left: ${normalWindows().length}`);
    } catch (e) {
        log(`FAIL console: ${e}`);
    }
    log('done');
}
