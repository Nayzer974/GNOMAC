// What reads /proc at rest, how often and at what cost: every call of the shared sampler (lib/sysread.js) is
// timed, and the calls that really scanned the processes or the sockets are counted.
//   SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/proc-reads.js tools/smoke-test.sh 120
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {sampler} from './lib/sysread.js';
import {log, wait} from './probe-kit.js';

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        if (GLib.getenv('GNOMAC_IDLE_QUIET'))
            extension._settings.set_boolean('enable-updater', false);
        await wait(15000);
        Main.overview.hide();
        const original = sampler.get.bind(sampler);
        let calls = 0;
        let fresh = 0;
        let scans = 0;
        let sockets = 0;
        let totalUs = 0;
        let scanUs = 0;
        const stamps = [];
        sampler.get = (...args) => {
            const procAt = sampler._procAt;
            const sockAt = sampler._listeningAt;
            const t0 = GLib.get_monotonic_time();
            const result = original(...args);
            const us = GLib.get_monotonic_time() - t0;
            calls++;
            if (us > 200) {
                fresh++;
                totalUs += us;
            }
            if (sampler._procAt !== procAt) {
                scans++;
                scanUs += us;
                stamps.push(((t0 / 1e6) % 1000).toFixed(1));
            }
            if (sampler._listeningAt !== sockAt)
                sockets++;
            return result;
        };
        const seconds = 60;
        await wait(seconds * 1000);
        sampler.get = original;
        log(`sampler: ${calls} calls in ${seconds} s (${(calls / seconds).toFixed(2)}/s), ${fresh} real reads costing ${(totalUs / 1000).toFixed(0)} ms in all`);
        log(`sampler: process scans ${scans} (every ${scans ? (seconds / scans).toFixed(1) : '-'} s), cost ${(scanUs / 1000).toFixed(0)} ms in all = ${(scanUs / 1e4 / seconds).toFixed(2)} % of a core; socket reads ${sockets}`);
        log(`sampler: all reads together = ${(totalUs / 1e4 / seconds).toFixed(2)} % of a core; wantProcesses ${sampler.wantProcesses}, wantLink ${sampler.wantLink}`);
        log(`sampler: scan instants ${stamps.join(' ')}`);
    } catch (e) {
        log(`FAIL proc: ${e}\n${e.stack}`);
    }
    log('done');
}
