// The clipboard page of the notch, while the shell closes: the stage destroys the page's actors before anything calls the
// page's own destroy(), and the clipboard read that was already on its way then answers into a list that is gone. A real
// logout showed "has been already disposed" at lib/notchPages.js (ClipboardPage.refresh). Here the actor is destroyed the
// same way and the clipboard changes; nothing may be said about a disposed object, and the page must still work when it is
// not torn down.
//   SMOKE_KEEP=1 SMOKE_DRIVER=tools/probes/notch-clipboard-teardown.js tools/smoke-test.sh 120; grep -c 'already disposed' /tmp/gnomac-smoke.log   (must be 0)
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {startClipboard, stopClipboard, copyText} from './lib/clipboardHistory.js';
import {ClipboardPage} from './lib/notchPages.js';
import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `notch-clipboard: ${label} ok` : `FAIL notch-clipboard: ${label} ${detail}`);

export async function run() {
    try {
        await wait(8000);
        startClipboard();
        const page = new ClipboardPage();
        Main.layoutManager.uiGroup.add_child(page.actor);

        copyText('first');
        await wait(800);
        ok('a live page lists what is copied', page._list.get_n_children() === 1, `${page._list.get_n_children()}`);

        // what the closing shell does: the actors go, the page's destroy() is not reached
        page.actor.destroy();
        copyText('second');
        await wait(800);
        copyText('third');
        await wait(800);
        ok('a copy after the actor is gone is survived', true);
        page.destroy();
        stopClipboard();
    } catch (e) {
        log(`FAIL notch-clipboard: ${e.message}\n${e.stack}`);
    }
    log('done');
}
