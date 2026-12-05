// Measures what the shell costs while NOTHING happens: CPU (percent of one core)
// and resident memory of the gnome-shell process of the test session, over 30 s,
// after a warm-up. Run it with and without a theme to see what a theme adds:
//
//   SMOKE_MONITORS=1920x1080 SMOKE_THEME_DIR=<theme folder> SMOKE_DRIVER=tools/probes/idle-cost.js tools/smoke-test.sh 120
//   SMOKE_MONITORS=1920x1080 SMOKE_DRIVER=tools/probes/idle-cost.js tools/smoke-test.sh 120
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {drawnAreas} from './lib/widgetCanvas.js';
import {readText, sampler} from './lib/sysread.js';
import {log, wait} from './probe-kit.js';

const text = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
const ticks = () => {
    const f = text('/proc/self/stat');
    const rest = f.slice(f.lastIndexOf(')') + 2).split(' ');
    return Number(rest[11]) + Number(rest[12]);
};
const rssMb = () => Math.round(Number(/VmRSS:\s+(\d+)/.exec(text('/proc/self/status'))[1]) / 1024);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        // Quiet mode: no update check and no weather request while measuring (they come at random times and
        // are not what is measured here): GNOMAC_IDLE_QUIET=1.
        if (GLib.getenv('GNOMAC_IDLE_QUIET'))
            extension._settings.set_boolean('enable-updater', false);
        await wait(15000);                    // warm-up: the modules are built, the first paints are done
        Main.overview.hide();
        const hz = 100;                       // clock ticks per second on Linux
        for (const a of drawnAreas) {
            a._paints = 0;
            a._us = 0;
            a._sets = 0;
        }
        const t0 = ticks();
        const w0 = GLib.get_monotonic_time();
        // Buckets: the cost second by second in slices of 5 s (GNOMAC_IDLE_BUCKETS=1), to see WHEN the bursts come.
        if (GLib.getenv('GNOMAC_IDLE_BUCKETS')) {
            const slices = [];
            let last = ticks();
            for (let i = 0; i < 12; i++) {
                await wait(5000);
                const now = ticks();
                slices.push(((now - last) / hz / 5 * 100).toFixed(1));
                last = now;
            }
            log(`  5 s slices (% of a core): ${slices.join(' ')}`);
        }
        await wait(30000);
        const seconds = (GLib.get_monotonic_time() - w0) / 1e6;
        const cpu = 100 * (ticks() - t0) / hz / seconds;
        log(`idle cost: ${cpu.toFixed(2)} % of one core over ${seconds.toFixed(0)} s, ${rssMb()} MB resident, theme ${extension._settings.get_boolean('theme-pack-enabled') ? 'on' : 'off'}, ${extension._modules.length} modules`);
        // Which drawn node paints how often, and what it costs (the rest is the shell itself).
        let totalUs = 0;
        for (const a of drawnAreas) {
            totalUs += a._us;
            log(`  node ${a.width - 12}x${a.height - 12}: ${a._sets} updates, ${a._paints} paints, ${(a._us / 1000).toFixed(0)} ms`);
        }
        if (GLib.getenv('GNOMAC_IDLE_PHASES')) {
            // Attribution: hide one part after the other (cumulatively) and measure again.
            const topOf = actor => {
                let a = actor;
                while (a.get_parent() && a.get_parent() !== Main.layoutManager.uiGroup)
                    a = a.get_parent();
                return a;
            };
            const [first] = [...drawnAreas];
            const hud = global.window_group.get_children().find(c => c.name === 'gnomacHudOverlay');
            const parts = [
                ['node widgets', first ? topOf(first) : null], ['HUD overlay', hud],
                ['top panel', Main.panel], ['dock', Main.layoutManager.uiGroup.get_children().find(c => c.name === 'gnomacDock' || c.style_class?.includes('gnomac-dock'))],
            ];
            const us = fn => {
                const t = GLib.get_monotonic_time();
                for (let i = 0; i < 20; i++)
                    fn();
                return (GLib.get_monotonic_time() - t) / 20;
            };
            log(`  sampler.get() with a process scan: ${us(() => { sampler._t = 0; sampler._procAt = 0; sampler.get(); }).toFixed(0)} us per call`);
            log(`  sampler.get() without: ${us(() => { sampler._t = 0; sampler._procAt = GLib.get_monotonic_time() / 1e6 + 100; sampler.get(); }).toFixed(0)} us per call`);
            sampler._procAt = 0;
            const g = sampler._gpu;
            const files = ['/proc/stat', '/proc/meminfo', '/proc/net/dev', '/proc/net/tcp', '/proc/net/tcp6', '/proc/uptime',
                ...(g ? [`${g.dir}/gpu_busy_percent`, `${g.dir}/mem_info_vram_used`, `${g.dir}/mem_info_vram_total`, g.temp].filter(Boolean) : []),
                sampler._cpuTemp, `${sampler._battery}/capacity`, `${sampler._battery}/status`].filter(Boolean);
            for (const f of files)
                log(`  read ${f}: ${us(() => readText(f)).toFixed(0)} us`);
            log(`  disk query: ${us(() => Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null)).toFixed(0)} us`);
            for (const tile of extension.widgets._tiles)
                log(`  update ${tile.instance?.type ?? '?'}: ${us(() => tile.built?.update?.()).toFixed(0)} us`);
            const logic = [
                ['widgets 1 s tick', () => { GLib.source_remove(extension.widgets._timeoutId); }],
                ['top bar clock timer', () => { const m = extension._modules.find(x => x._clockTimeout); if (m) GLib.source_remove(m._clockTimeout); }],
                ['HUD overlay timer', () => { const m = extension._modules.find(x => x._hud?._later); if (m) GLib.source_remove(m._hud._later); }],
            ];
            for (const [name, stop] of logic) {
                try {
                    stop();
                } catch (e) {
                    log(`  cannot stop ${name}: ${e}`);
                }
                await wait(3000);
                const p0 = ticks();
                const q0 = GLib.get_monotonic_time();
                await wait(20000);
                const c = 100 * (ticks() - p0) / hz / ((GLib.get_monotonic_time() - q0) / 1e6);
                log(`  stopped up to ${name}: ${c.toFixed(2)} %`);
            }
            for (const [name, actor] of parts) {
                actor?.hide();
                await wait(3000);
                const p0 = ticks();
                const q0 = GLib.get_monotonic_time();
                await wait(20000);
                const c = 100 * (ticks() - p0) / hz / ((GLib.get_monotonic_time() - q0) / 1e6);
                log(`  hidden up to ${name}${actor ? '' : ' (NOT FOUND)'}: ${c.toFixed(2)} %`);
            }
        }
        log(`  drawn nodes total: ${(totalUs / 1000 / seconds / 10).toFixed(2)} % of one core`);
    } catch (e) {
        log(`FAIL idle: ${e}`);
    }
    log('done');
}
