// The modes of concentration (modules/focus.js, docs/PLAN-CONCENTRATION.md). Pure: no gi:// import, so that node can test it.
//
// A mode is a list of REAL settings and the value it gives them: "schema key" -> value, where the schema is "own" for GNOMAC's own
// settings. Entering a mode notes what the owner had (only for what it changes) and leaving gives it back, except what the owner changed
// meanwhile. A setting that cannot be read on this machine (null) is skipped, never guessed.

const BANNERS = 'org.gnome.desktop.notifications show-banners';
const NIGHT = 'org.gnome.settings-daemon.plugins.color night-light-enabled';

export const MODES = {
    off: {},
    work: {[BANNERS]: false, 'own enable-widgets': false, 'own dock-badges': false},
    night: {[BANNERS]: false, 'own enable-widgets': false, 'own dock-badges': false, [NIGHT]: true},
};

// Whole hours; a range may run across midnight.
export const DEFAULT_SCHEDULE = {work: {from: 9, to: 18}, night: {from: 22, to: 7}};

const inRange = (minute, range) => {
    if (!range || !Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from === range.to)
        return false;
    const from = range.from * 60;
    const to = range.to * 60;
    return from < to ? minute >= from && minute < to : minute >= from || minute < to;
};

// The mode the schedule asks for at `minute` of the day (0..1439). Night wins over work.
export function modeAt(minute, schedule) {
    if (!Number.isFinite(minute) || !schedule)
        return 'off';
    if (inRange(minute, schedule.night))
        return 'night';
    return inRange(minute, schedule.work) ? 'work' : 'off';
}

const ORDER = ['off', 'work', 'night'];
export const nextMode = mode => ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length] ?? 'off';

// Entering `mode`: what to write, and the owner's values to note. `current` is {"schema key": value or null}.
export function planEnter(mode, current) {
    const set = {};
    const previous = {};
    for (const [id, wanted] of Object.entries(MODES[mode] ?? {})) {
        const now = current[id];
        if (now === null || now === undefined || now === wanted)
            continue;
        set[id] = wanted;
        previous[id] = now;
    }
    return {set, previous};
}

// Leaving `mode`: each setting goes back to the noted value, unless it is no longer what the mode set (the owner changed it).
export function planLeave(mode, previous, current) {
    const set = {};
    for (const [id, wanted] of Object.entries(MODES[mode] ?? {})) {
        if (id in previous && current[id] === wanted)
            set[id] = previous[id];
    }
    return {set};
}
