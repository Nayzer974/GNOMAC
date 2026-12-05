// Where the hot corners are and what they can do, as plain data (no gi:// import:
// tools/test-corners-spec.mjs runs it with node). Used by modules/hotCorners.js and prefs.js.

export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

// The order is the one of the choices in the preferences.
export const ACTIONS = ['none', 'mission-control', 'desktop', 'notifications', 'apps', 'launchpad', 'lock', 'display-sleep'];

export const ZONE = 2; // px: the side of the square that listens

export const settingKey = corner => `corner-${corner}`;

const inside = (m, x, y) => x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height;

// The pixel in a corner of a monitor.
export function cornerPixel(m, corner) {
    return {
        x: corner.endsWith('left') ? m.x : m.x + m.width - 1,
        y: corner.startsWith('top') ? m.y : m.y + m.height - 1,
    };
}

// A corner of the primary monitor is always a corner. Elsewhere it is one only if no other monitor lies just beside or
// just above/below it: the pointer would cross it on its way to that monitor (GNOME's own rule for its corner).
export function isCorner(monitors, primaryIndex, index, corner) {
    if (index === primaryIndex)
        return true;
    const {x, y} = cornerPixel(monitors[index], corner);
    const beside = [x + (corner.endsWith('left') ? -1 : 1), y];
    const beyond = [x, y + (corner.startsWith('top') ? -1 : 1)];
    return !monitors.some((other, i) => i !== index && (inside(other, ...beside) || inside(other, ...beyond)));
}

// The squares to listen to: one for each corner that has an action, on every monitor where it is a real corner.
// assignments: {'top-left': 'desktop', …}
export function hotZones(monitors, primaryIndex, assignments) {
    const zones = [];
    monitors.forEach((m, index) => {
        for (const corner of CORNERS) {
            const action = assignments[corner];
            if (!action || action === 'none' || !ACTIONS.includes(action) || !isCorner(monitors, primaryIndex, index, corner))
                continue;
            zones.push({
                monitor: index, corner, action,
                x: corner.endsWith('left') ? m.x : m.x + m.width - ZONE,
                y: corner.startsWith('top') ? m.y : m.y + m.height - ZONE,
                width: ZONE, height: ZONE,
            });
        }
    });
    return zones;
}
