// The backup part of the preferences, built and driven in a window of its own (tools/prefs-port-smoke.js): the lines it prints are the result.
//   SMOKE_DRIVER=tools/probes/prefs-port.js tools/smoke-test.sh 150
import Gio from 'gi://Gio';

import {log, wait} from './probe-kit.js';

export async function run(extension) {
    try {
        await wait(14000);
        // The window gets settings of its own (the memory backend). The test session keeps its settings in one keyfile that the shell and this window
        // would both write: the shell writes the whole file back from what it knew, and an hour of tracing showed it undoing a value the window had just
        // set 40 ms before. That is the test environment, not what is tested.
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE});
        launcher.setenv('GSETTINGS_BACKEND', 'memory', true);
        const proc = launcher.spawnv(['gjs', '-m', `${extension.path}/prefs-port-smoke.js`, extension.path]);
        const output = await new Promise(resolve => proc.communicate_utf8_async(null, null, (p, res) => {
            try {
                resolve(p.communicate_utf8_finish(res)[1] ?? '');
            } catch (e) {
                resolve(`FAIL reading the test: ${e}`);
            }
        }));
        const lines = output.split('\n').filter(l => l.startsWith('GNOMAC-PREFS: '));
        for (const line of lines)
            log(`prefs-port: ${line.slice('GNOMAC-PREFS: '.length)}`);
        const bad = output.split('\n').filter(l => /FAIL|Gjs-CRITICAL|JS ERROR|TypeError/.test(l));
        if (bad.length)
            log(`FAIL prefs-port: ${bad.slice(0, 3).join(' | ').slice(0, 300)}`);
        if (!lines.some(l => /done$/.test(l)))
            log('FAIL prefs-port: the test did not reach its end');
        if (lines.filter(l => / ok$/.test(l)).length < 17)
            log(`FAIL prefs-port: only ${lines.filter(l => / ok$/.test(l)).length} checks passed (17 expected)`);
    } catch (e) {
        log(`FAIL prefs-port: ${e}\n${e.stack}`);
    }
    log('done');
}
