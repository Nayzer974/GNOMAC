// lib/hudText.js: the identifier of a widget, the category of a notification and
// the role of an app. Run: node tools/test-hud-text.mjs
import {bracketSegments, isoWeek, tagSpan, widgetTag} from '../extension/gnomac@nayzer974.github.io/lib/hudGeometry.js';
import {appRole, moduleCode, notificationCategory} from '../extension/gnomac@nayzer974.github.io/lib/hudText.js';

let failed = 0;
const check = (label, ok, detail = '') => {
    if (!ok)
        failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  ${detail}`}`);
};

check('a widget code looks like WG-nn and is stable', /^WG-[1-9][0-9]$/.test(moduleCode('Weather')) && moduleCode('Weather') === moduleCode('Weather'));
check('different titles mostly get different codes', new Set(['Weather', 'Reminders', 'Now Playing', 'Progress', 'Notes', 'Battery', 'System']
    .map(moduleCode)).size >= 6);
check('a code never leaves 10..99', Array.from({length: 300}, (_, i) => Number(moduleCode(`title ${i}`).slice(3))).every(n => n >= 10 && n <= 99));
check('security words give SECURITY EVENT', notificationCategory('', 'New connection detected') === 'SECURITY EVENT' &&
    notificationCategory('NetworkManager', 'VPN connected') === 'SECURITY EVENT');
check('downloads, updates, power, devices, messages', notificationCategory('Firefox', 'Download complete') === 'TRANSFER' &&
    notificationCategory('Software', 'Mise à jour disponible') === 'SYSTEM UPDATE' && notificationCategory('Power', 'Battery low') === 'POWER' &&
    notificationCategory('', 'Bluetooth device connected') === 'DEVICE' && notificationCategory('Discord', 'New message') === 'MESSAGE');
check('anything else is a SYSTEM SIGNAL, nothing breaks on empty input', notificationCategory('Calculator', 'Hello') === 'SYSTEM SIGNAL' &&
    notificationCategory(null, undefined) === 'SYSTEM SIGNAL');
check('app roles', appRole('org.gnome.Nautilus.desktop') === 'files' && appRole('org.gnome.Console.desktop') === 'terminal' &&
    appRole('firefox.desktop') === 'browser' && appRole('org.gnome.Settings.desktop') === 'settings' && appRole('org.gnome.TextEditor.desktop') === 'editor' &&
    appRole('org.gnome.SystemMonitor.desktop') === 'monitor');
check('an unknown app has no role', appRole('some.random.App.desktop') === '' && appRole(undefined) === '' && appRole(null) === '');

// ---- HUD frame geometry
const tl = bracketSegments(100, 60, {arm: 12, inset: 2, corners: ['tl']})[0];
check('a bracket: two arms of the right length meeting in the corner', JSON.stringify(tl) === '[[2,14],[2,2],[14,2]]', JSON.stringify(tl));
const both = bracketSegments(100, 60);
check('by default the corners that a top-right / bottom-left cut leaves: top-left and bottom-right', both.length === 2 &&
    JSON.stringify(both[1]) === '[[98,46],[98,58],[86,58]]', JSON.stringify(both));
check('four corners, none, and unknown names ignored', bracketSegments(80, 80, {corners: ['tl', 'tr', 'br', 'bl']}).length === 4 &&
    bracketSegments(80, 80, {corners: []}).length === 0 && bracketSegments(80, 80, {corners: ['up']}).length === 0);
check('a tiny frame shortens its arms instead of crossing them', (() => {
    const [p, q, r] = bracketSegments(18, 18, {arm: 12, corners: ['tl']})[0];
    return p[1] - q[1] === 6 && r[0] - q[0] === 6;
})());
check('a tag only where there is room', tagSpan(200) !== null && tagSpan(200).left === 14 && tagSpan(200).right === 182 && tagSpan(50) === null);
check('ISO weeks, around the year end', isoWeek(new Date(2026, 10, 2)) === 45 && isoWeek(new Date(2026, 0, 1)) === 1 &&
    isoWeek(new Date(2024, 11, 30)) === 1 && isoWeek(new Date(2021, 0, 3)) === 53);
check('widget tags: only a useful fact, or nothing', widgetTag('analog', {zone: 'CET', offsetHours: 1}) === 'CET · UTC+1' && widgetTag('analog', {zone: 'GMT+1', offsetHours: 1}) === 'UTC+1' && widgetTag('analog', {offsetHours: 0}) === 'UTC+0' &&
    widgetTag('analog', {zone: 'EST', offsetHours: -5}) === 'EST · UTC-5' && widgetTag('calendar', {now: new Date(2026, 10, 2)}) === 'SEM 45' &&
    widgetTag('reminders', {open: 3}) === '3 OUVERTS' && widgetTag('reminders', {open: 1}) === '1 OUVERT' && widgetTag('reminders', {}) === '' &&
    widgetTag('music') === '' && widgetTag('weather') === '' && widgetTag('progress') === '');

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall HUD text checks passed');
process.exit(failed ? 1 : 0);
