// The "node" material of a complete theme whose widgets are nodes (theme field
// widgets.style = "node"): what replaces the glass behind a widget. A translucent
// face in the theme's accent with a cut corner, a darker face behind it offset
// down and right (the volume of the cube tiles of a system-check screen), a lit
// edge on the top and the left, and on the big nodes a second contour inside.
// An ACTIVE node (one that asks for attention) is solid. Drawn once, redrawn only
// when it changes: no timer. Same small interface as GlassSurface for what the
// widget manager calls (setStageOrigin, followPointer).

import GObject from 'gi://GObject';
import St from 'gi://St';

import {themeState} from './themeState.js';

const DEPTH = 9;

export const NodeSurface = GObject.registerClass(
class NodeSurface extends St.DrawingArea {
    _init(width, height) {
        super._init({reactive: false, width: width + DEPTH, height: height + DEPTH});
        this._w = width;
        this._h = height;
        this._active = false;
        this.connect('repaint', () => this._paint());
    }

    setActive(active) {
        if (this._active === active)
            return;
        this._active = active;
        this.queue_repaint();
    }

    // (The glass interface: nothing to align, no pointer glow.)
    setStageOrigin() {}

    followPointer() {}

    _paint() {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = this.get_context();
        const w = this._w;
        const h = this._h;
        const cut = Math.min(themeState.radius(20), 16);
        const rgb = (c, a) => [c.r / 255, c.g / 255, c.b / 255, a];
        // The structure is the theme's `red` (darker), the active node its accent.
        const red = palette.red ?? palette.accent;
        const face = (dx, dy, inset = 0, k = cut) => {
            const x0 = dx + inset;
            const y0 = dy + inset;
            const x1 = dx + w - inset;
            const y1 = dy + h - inset;
            cr.moveTo(x0, y0);
            cr.lineTo(x1 - k, y0);
            cr.lineTo(x1, y0 + k);
            cr.lineTo(x1, y1);
            cr.lineTo(x0, y1);
            cr.closePath();
        };
        // The face behind, offset: the volume.
        face(DEPTH, DEPTH);
        cr.setSourceRGBA(...rgb(this._active ? palette.accent : red, this._active ? 0.18 : 0.10));
        cr.fill();
        // The face.
        face(0, 0);
        cr.setSourceRGBA(...rgb(this._active ? palette.accent : red, this._active ? 0.94 : 0.22));
        cr.fill();
        if (!this._active) {
            // The lit edge: the left and the top, and the cut.
            cr.setLineWidth(1);
            cr.setSourceRGBA(...rgb(palette.accent, 0.6));
            cr.moveTo(0.5, h - 0.5);
            cr.lineTo(0.5, 0.5);
            cr.lineTo(w - cut - 0.5, 0.5);
            cr.lineTo(w - 0.5, cut + 0.5);
            cr.stroke();
            // A second contour inside on the big nodes (the double border).
            if (w >= 300 && h >= 300) {
                face(0, 0, 6, Math.max(cut - 4, 4));
                cr.setSourceRGBA(...rgb(palette.accent, 0.28));
                cr.stroke();
            }
        }
        cr.$dispose();
    }
});
