// The geometry of a HUD frame, as pure functions (no GNOME library:
// tools/test-hud-text.mjs tests them with node). lib/hudFrame.js draws it.

// The corner brackets of a frame: for each corner asked ('tl', 'tr', 'br',
// 'bl'), a polyline of three points [end of the arm, the corner, end of the
// other arm], `inset` px inside the edge and `arm` px long.
export function bracketSegments(width, height, {arm = 12, inset = 2, corners = ['tl', 'br']} = {}) {
    const a = Math.min(arm, Math.floor(width / 3), Math.floor(height / 3));
    const x0 = inset;
    const y0 = inset;
    const x1 = width - inset;
    const y1 = height - inset;
    const all = {
        tl: [[x0, y0 + a], [x0, y0], [x0 + a, y0]],
        tr: [[x1 - a, y0], [x1, y0], [x1, y0 + a]],
        br: [[x1, y1 - a], [x1, y1], [x1 - a, y1]],
        bl: [[x0 + a, y1], [x0, y1], [x0, y1 - a]],
    };
    return corners.filter(c => all[c]).map(c => all[c]);
}

// The room a tag may use along the bottom edge: from `left` to `right`, between
// the brackets and the cut corner; null when the frame is too small for text.
export function tagSpan(width, {arm = 12, cut = 6, minimum = 36} = {}) {
    const left = cut + 8;
    const right = width - arm - 6;
    return right - left >= minimum ? {left, right} : null;
}

// ISO 8601 week number of a date (the week of the Thursday).
export function isoWeek(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

// The one useful fact a widget's frame may carry, or '' (no tag is better than
// a decoration): the time zone of a clock, the week of a calendar, the open
// reminders. `ctx`: {now: Date, offsetHours, zone, open}.
export function widgetTag(type, ctx = {}) {
    const now = ctx.now ?? new Date();
    if (type === 'analog' || type === 'clock') {
        const o = ctx.offsetHours ?? 0;
        const utc = `UTC${o >= 0 ? '+' : '-'}${Math.abs(o)}`;
        // "GMT+1" and "UTC+1" say the same thing as the offset: say it once.
        return !ctx.zone || /^(GMT|UTC)/.test(ctx.zone) ? utc : `${ctx.zone} · ${utc}`;
    }
    if (type === 'calendar')
        return `SEM ${String(isoWeek(now)).padStart(2, '0')}`;
    if (type === 'reminders')
        return typeof ctx.open === 'number' ? `${ctx.open} OUVERT${ctx.open > 1 ? 'S' : ''}` : '';
    return '';
}
