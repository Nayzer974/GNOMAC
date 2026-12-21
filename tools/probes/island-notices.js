// Notification cards of the Dynamic Island (modules/dynamicIsland.js): a notification with an action gets a pill that
// runs it and closes the card; a hairline along the bottom shortens with the time the card has left (red when the
// notification is urgent); a swipe sends the card away and the next one in line takes its place; a long action label
// gets no pill.
//   SMOKE_DRIVER=tools/probes/island-notices.js GNOMAC_SMOKE_SHOT=/some/dir tools/smoke-test.sh 200
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {findModule, log, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `island-notices: ${label} ok` : `FAIL island-notices: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const island = findModule(extension, 'DynamicIsland');
        const widget = island.island;
        const title = () => widget.noticeTitle.text;

        // an action: the pill, then the click runs it and closes the card
        let ran = 0;
        island._showNotice({title: 'Léa', body: 'On se retrouve à 19 h ?', actions: [{label: 'Répondre', activate: () => ran++}]});
        await wait(1500);
        ok('the card is on show', island._mode === 'notice' && title() === 'Léa', `${island._mode} ${title()}`);
        ok('the action is a pill', widget.noticeAction.visible && widget.noticeAction.label === 'Répondre');
        ok('the hairline is there', widget.noticeBar.visible && widget.noticeBar.width > 100, `${widget.noticeBar.width}`);
        const before = widget.noticeBar.width;
        await shot('island-notice-action');
        await wait(1500);
        ok('and it shortens as time goes by', widget.noticeBar.width < before - 4, `${before} -> ${widget.noticeBar.width}`);
        widget.noticeAction.emit('clicked', 0);
        ok('the pill runs the action', ran === 1, `${ran}`);
        ok('and closes the card', island._noticeUntil === 0);
        await wait(1500);

        // urgent: a red hairline; a long label: no pill
        island._showNotice({title: 'Disque plein', body: 'Plus de place sur /home', urgency: MessageTray.Urgency.CRITICAL,
            actions: [{label: 'Un libellé beaucoup trop long pour une pastille', activate: () => {}}]});
        await wait(1500);
        ok('an urgent card has a red hairline', (widget.noticeBar.get_style() ?? '').includes('255, 69, 58'), String(widget.noticeBar.get_style()));
        ok('a long label gets no pill', !widget.noticeAction.visible);
        await shot('island-notice-urgent');

        // a swipe: the card goes, the next one in line comes
        island._noticeUntil = 0;
        await wait(1500);
        island._showNotice({title: 'Premier', body: 'a'});
        await wait(900);
        island._showNotice({title: 'Second', body: 'b'});
        await wait(200);
        ok('the second waits behind the first', title() === 'Premier' && island._noticeQueue.length === 1 && widget.noticeMore.text === '+1',
            `${title()} ${island._noticeQueue.length}`);
        ok('a swipe dismisses the card', island._dismissNotice() === true);
        await wait(1500);
        ok('the next one takes its place', title() === 'Second', title());
        island._noticeUntil = 0;
        await wait(1800);
        ok('nothing to dismiss when no card is on show', island._dismissNotice() === false);
        ok('no modal grab is held', Main.modalCount === 0, `${Main.modalCount}`);
    } catch (e) {
        log(`FAIL island-notices: ${e.message}\n${e.stack}`);
    }
    log('done');
}
