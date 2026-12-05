// Prints the names of the shell modules that SYSTEM CONTROL uses (read only: nothing is called).
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

export async function run() {
    await wait(9000);
    for (const path of ['misc/systemActions.js', 'ui/status/volume.js', 'misc/loginManager.js', 'ui/status/brightness.js', 'ui/status/bluetooth.js', 'ui/status/network.js', 'ui/status/powerProfiles.js']) {
        try {
            const m = await import(`resource:///org/gnome/shell/${path}`);
            log(`${path}: exports ${Object.keys(m).join(', ')}`);
            if (path === 'misc/systemActions.js' && m.getDefault) {
                const a = m.getDefault();
                const names = new Set();
                for (let o = Object.getPrototypeOf(a); o && o !== Object.prototype; o = Object.getPrototypeOf(o))
                    Object.getOwnPropertyNames(o).forEach(n => names.add(n));
                log(`  SystemActions: ${[...names].filter(n => /activate|can|Lock|Suspend|Power|Shutdown/i.test(n)).join(', ')}`);
            }
            if (path === 'misc/loginManager.js' && m.getLoginManager) {
                const l = m.getLoginManager();
                const names = new Set();
                for (let o = Object.getPrototypeOf(l); o && o !== Object.prototype; o = Object.getPrototypeOf(o))
                    Object.getOwnPropertyNames(o).forEach(n => names.add(n));
                log(`  LoginManager: ${[...names].filter(n => /suspend|powerOff|lock|canS|canP|hibern/i.test(n)).join(', ')}`);
            }
        } catch (e) {
            log(`${path}: ${e.message}`);
        }
    }
    const qs = Main.panel.statusArea.quickSettings;
    log(`quickSettings props: ${Object.keys(qs).filter(k => k.startsWith('_')).join(', ')}`);
    log('done');
}
