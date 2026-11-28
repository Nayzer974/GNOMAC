// The measures of the performance budget (tools/perf-check.sh judges them against tools/perf-budget.json): what the shell costs while NOTHING happens, on
// the desktop and under the lock screen, how many frames it paints, and whether lock and unlock leave memory behind. Each is written as `PERF name value`.
//   SMOKE_KEEP=1 SMOKE_MONITORS=1920x1080 SMOKE_DRIVER=tools/probes/perf-budget.js tools/smoke-test.sh 280
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

const HZ = 100;                         // clock ticks per second on Linux
const text = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
const ticks = () => {
    const f = text('/proc/self/stat');
    const rest = f.slice(f.lastIndexOf(')') + 2).split(' ');
    return Number(rest[11]) + Number(rest[12]);
};
const rssMb = () => Number(/VmRSS:\s+(\d+)/.exec(text('/proc/self/status'))[1]) / 1024;
const put = (name, value) => log(`PERF ${name} ${value.toFixed(3)}`);

async function lock() {
    const shield = Main.screenShield;
    shield.lock(false);
    await wait(2500);
    shield._wakeUpScreen();
    await wait(3000);
    return shield;
}

async function unlock(shield) {
    shield.deactivate(false);
    let waited = 0;
    while ((shield.locked || shield.actor.visible || Main.sessionMode.currentMode !== 'user') && waited < 14000) {
        await wait(100);
        waited += 100;
    }
    await wait(1500);
}

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        // (no update check while measuring: it comes at a random time and is not what is measured)
        if (extension._settings.settings_schema.has_key('enable-updater'))
            extension._settings.set_boolean('enable-updater', false);
        await wait(15000);              // the modules are built, the first paints are done
        Main.overview.hide();
        await wait(1500);

        let frames = 0;
        const frameId = global.stage.connect('after-paint', () => frames++);
        const measure = async seconds => {
            frames = 0;
            const t0 = ticks();
            const w0 = GLib.get_monotonic_time();
            await wait(seconds * 1000);
            const elapsed = (GLib.get_monotonic_time() - w0) / 1e6;
            return {cpu: 100 * (ticks() - t0) / HZ / elapsed, frames: frames / elapsed};
        };

        const desktop = await measure(30);
        put('idle_cpu_pct', desktop.cpu);
        put('idle_frames_per_s', desktop.frames);
        put('rss_mb', rssMb());

        const shield = await lock();
        const locked = await measure(20);
        put('locked_cpu_pct', locked.cpu);
        put('locked_frames_per_s', locked.frames);
        await unlock(shield);
        const back = await measure(10);
        put('unlocked_cpu_pct', back.cpu);

        // lock and unlock five times: what is still held afterwards, once the garbage is collected
        System.gc();
        await wait(1500);
        const before = rssMb();
        for (let i = 0; i < 5; i++)
            await unlock(await lock());
        System.gc();
        await wait(2500);
        put('rss_growth_mb', rssMb() - before);
        global.stage.disconnect(frameId);
    } catch (e) {
        log(`FAIL perf-budget: ${e}\n${e.stack}`);
    }
    log('done');
}
