// A HUD frame: the corner brackets (and one useful tag) that a complete theme
// draws on its panels, in the theme's accent. A transparent drawing area that
// takes no input and is redrawn only when its size or tag changes: no timer.
// The geometry is lib/hudGeometry.js (pure, tested).

import St from 'gi://St';

import {bracketSegments, tagSpan} from './hudGeometry.js';
import {themeState} from './themeState.js';

const rgb = (c, a = 1) => [c.r / 255, c.g / 255, c.b / 255, a];

// `corners`: which corners get a bracket (the ones that are not cut: top-left
// and bottom-right for the usual cut). `tag`: small text on the bottom edge.
export function createHudFrame({width = 10, height = 10, tag = '', corners = ['tl', 'br'], arm = 12} = {}) {
    const area = new St.DrawingArea({reactive: false, width, height});
    area._tag = tag;
    area.connect('repaint', a => {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = a.get_context();
        const [w, h] = a.get_surface_size();
        cr.setLineWidth(2);
        cr.setLineCap(0);
        cr.setSourceRGBA(...rgb(palette.accent, 0.95));
        for (const [p, q, r] of bracketSegments(w, h, {arm, corners})) {
            cr.moveTo(p[0], p[1]);
            cr.lineTo(q[0], q[1]);
            cr.lineTo(r[0], r[1]);
            cr.stroke();
        }
        const span = a._tag ? tagSpan(w, {arm}) : null;
        if (span) {
            cr.selectFontFace('Oxanium', 0, 1);
            cr.setFontSize(8);
            cr.setSourceRGBA(...rgb(palette.ink, 0.7));
            cr.moveTo(span.left, h - 6);
            cr.showText(a._tag);
        }
        cr.$dispose();
    });
    // Resize, and change the tag, only when something changed.
    area.setGeometry = (x, y, w, h) => {
        if (area.x !== x || area.y !== y)
            area.set_position(x, y);
        if (area.width !== w || area.height !== h) {
            area.set_size(w, h);
            area.queue_repaint();
        }
    };
    area.setTag = text => {
        if (area._tag !== text) {
            area._tag = text;
            area.queue_repaint();
        }
    };
    return area;
}
