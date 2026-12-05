// (Optional, setting `extended-nodes`, off by default: the extended mode leaves the display to the
// applications.) The nodes of a node theme on every display but the primary one: the clock, the power and
// the weather in the left column, then the bottom row (security, network, processes, disk),
// drawn with the same drawings as the primary desktop (lib/widgetCanvas.js) at each
// display's own scale, in the mock-up's coordinates. The centre and the right side stay
// free for windows. They are plain nodes: no editing, no dragging; they tick with the
// widgets' own second (modules/widgets.js), so there is no timer of their own.

import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {desktopLayer} from '../lib/desktopLayer.js';
import {MOCK, nodeOffset, nodeScale} from '../lib/nodeMetrics.js';
import {themeState} from '../lib/themeState.js';
import {CANVAS_TYPES} from '../lib/widgetCanvas.js';

// [type, column, row] in the grid of units (150 px, gap 14) of the mock-up.
const LAYOUT = [
    ['cclock', 0, 0], ['cpower', 2, 0], ['cweather', 2, 2],
    ['csec', 1, 4], ['cnet', 3, 4], ['cprc', 6, 4], ['cdsk', 8, 4],
];

export class SecondaryNodes {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._built = [];
    }

    enable() {
        // The extended mode keeps these displays free for the applications: nodes only on request.
        if (!themeState.nodes || !this._settings.get_boolean('extended-nodes'))
            return;
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._build());
        this._tick = seconds => {
            for (const node of this._built) {
                if (node.tick && seconds % node.tick === 0)
                    node.update?.();
            }
        };
        this._build();
        this._extension.widgets?.addTickListener(this._tick);
    }

    disable() {
        if (this._monitorsId) {
            Main.layoutManager.disconnect(this._monitorsId);
            this._monitorsId = 0;
        }
        if (this._tick)
            this._extension.widgets?.removeTickListener(this._tick);
        this._tick = null;
        this._clear();
    }

    _clear() {
        for (const node of this._built) {
            try {
                node.destroy?.();
            } catch (e) {
                logError(e, 'GNOMAC secondary node');
            }
            node.actor.destroy();
        }
        this._built = [];
        if (this._layer) {
            desktopLayer.release(this);
            this._layer = null;
        }
    }

    _build() {
        this._clear();
        const others = Main.layoutManager.monitors.filter((_m, i) => i !== Main.layoutManager.primaryIndex);
        if (!others.length)
            return;
        this._layer = desktopLayer.acquire(this).actor;
        for (const monitor of others) {
            const k = nodeScale(monitor.width, monitor.height);
            const left = monitor.x + nodeOffset(monitor.width, k) + MOCK.margin * k;
            const top = monitor.y + MOCK.top * k;
            for (const [type, col, row] of LAYOUT) {
                const def = CANVAS_TYPES[type];
                if (!def)
                    continue;
                try {
                    const built = def.build({
                        node: null, extension: this._extension, settings: this._settings, size: def.sizes[0], options: {},
                        instance: {id: `secondary-${type}`, type, options: {}}, accent: null,
                    });
                    built.actor.set_pivot_point(0, 0);
                    built.actor.set_scale(k, k);
                    built.actor.set_position(Math.round(left + col * 164 * k), Math.round(top + row * 164 * k));
                    this._layer.add_child(built.actor);
                    this._built.push(built);
                    built.update?.();
                } catch (e) {
                    logError(e, `GNOMAC secondary node ${type}`);
                }
            }
        }
    }
}
