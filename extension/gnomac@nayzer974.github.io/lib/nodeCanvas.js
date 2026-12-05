// The drawing primitives of the node desktop, a port of the mock-up's own
// drawing code (docs/concept-v3/bi.py) to Cairo + Pango: the same calls, the same
// coordinates, in the mock-up's pixels (the caller scales the context). A node is
// drawn by ONE function that reads like the mock-up's: that is how the real desktop
// gets the same shapes, proportions and details instead of an approximation made
// of ordinary widgets. It imports no shell library: tools/render-nodes.js draws the
// nodes with the mock-up's example values under plain gjs, to compare them with the
// mock-up image.

import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

import {textFloor} from './nodeMetrics.js';

const WEIGHTS = {400: Pango.Weight.NORMAL, 500: Pango.Weight.MEDIUM, 600: Pango.Weight.SEMIBOLD, 700: Pango.Weight.BOLD};

// "#rrggbb" or {r, g, b} (0..255) -> [r, g, b] in 0..1.
function rgb(color) {
    if (typeof color === 'string') {
        const n = parseInt(color.slice(1), 16);
        return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
    return [color.r / 255, color.g / 255, color.b / 255];
}

export class NodeCanvas {
    // `colors`: {void, graph, red, neon, ink, steel, empty, redLight} (hex or {r,g,b}).
    constructor(cr, colors) {
        this.cr = cr;
        this.c = colors;
        this.floor = 0;
    }

    // Keep text legible on a screen smaller than the mock-up: `k` is the composition's scale,
    // `contextScale` the scale of the context the caller draws in (see textFloor in nodeMetrics.js).
    legible(k, contextScale = k) {
        this.floor = textFloor(k, contextScale);
        return this;
    }

    set(color, alpha = 1) {
        this.cr.setSourceRGBA(...rgb(color), alpha);
    }

    // Text; (x, y) is the BASELINE start (anchor "start"), middle or end, as in SVG.
    text(x, y, s, {size = 14, fill = this.c.ink, weight = 400, anchor = 'start', ls = 0, op = 1, family = 'Oxanium'} = {}) {
        const cr = this.cr;
        size = Math.max(size, this.floor);
        const layout = PangoCairo.create_layout(cr);
        const fd = new Pango.FontDescription();
        fd.set_family(family);
        fd.set_weight(WEIGHTS[weight] ?? Pango.Weight.NORMAL);
        fd.set_absolute_size(size * Pango.SCALE);
        layout.set_font_description(fd);
        layout.set_text(String(s), -1);
        if (ls) {
            const attrs = new Pango.AttrList();
            attrs.insert(Pango.attr_letter_spacing_new(Math.round(ls * Pango.SCALE)));
            layout.set_attributes(attrs);
        }
        const [width] = layout.get_size();
        const w = width / Pango.SCALE - (ls && anchor !== 'start' ? ls : 0);
        const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
        const baseline = layout.get_baseline() / Pango.SCALE;
        this.set(fill, op);
        cr.moveTo(x0, y - baseline);
        PangoCairo.show_layout(cr, layout);
    }

    // The width of a text as `text()` would draw it (same font, size and letter-spacing).
    width(s, {size = 14, weight = 400, ls = 0, family = 'Oxanium'} = {}) {
        size = Math.max(size, this.floor);
        const layout = PangoCairo.create_layout(this.cr);
        const fd = new Pango.FontDescription();
        fd.set_family(family);
        fd.set_weight(WEIGHTS[weight] ?? Pango.Weight.NORMAL);
        fd.set_absolute_size(size * Pango.SCALE);
        layout.set_font_description(fd);
        layout.set_text(String(s), -1);
        if (ls) {
            const attrs = new Pango.AttrList();
            attrs.insert(Pango.attr_letter_spacing_new(Math.round(ls * Pango.SCALE)));
            layout.set_attributes(attrs);
        }
        return layout.get_size()[0] / Pango.SCALE - ls;
    }

    mono(x, y, s, size = 13, fill = this.c.ink, op = 1) {
        this.text(x, y, s, {size, fill, op, family: 'DejaVu Sans Mono'});
    }

    // The points of a rectangle with some corners cut at 45 degrees ('tl,tr,br,bl').
    cut(x, y, w, h, c = 10, corners = 'tr,bl') {
        const cs = new Set(corners.split(','));
        const p = [];
        p.push(...(cs.has('tl') ? [[x + c, y]] : [[x, y]]));
        p.push(...(cs.has('tr') ? [[x + w - c, y], [x + w, y + c]] : [[x + w, y]]));
        p.push(...(cs.has('br') ? [[x + w, y + h - c], [x + w - c, y + h]] : [[x + w, y + h]]));
        p.push(...(cs.has('bl') ? [[x + c, y + h], [x, y + h - c]] : [[x, y + h]]));
        if (cs.has('tl'))
            p.push([x, y + c]);
        return p;
    }

    path(points, close = true) {
        const cr = this.cr;
        points.forEach(([px, py], i) => (i ? cr.lineTo(px, py) : cr.moveTo(px, py)));
        if (close)
            cr.closePath();
    }

    // A polygon: fill and/or stroke, each with an opacity.
    poly(points, {fill = null, fillOp = 1, stroke = null, strokeOp = 1, sw = 1, close = true, dash = null} = {}) {
        const cr = this.cr;
        this.path(points, close);
        if (fill) {
            this.set(fill, fillOp);
            if (stroke)
                cr.fillPreserve();
            else
                cr.fill();
        }
        if (stroke) {
            cr.setLineWidth(sw);
            cr.setDash(dash ?? [], 0);
            this.set(stroke, strokeOp);
            cr.stroke();
            cr.setDash([], 0);
        }
    }

    line(x1, y1, x2, y2, color = this.c.neon, op = 0.4, sw = 1) {
        const cr = this.cr;
        cr.setLineWidth(sw);
        this.set(color, op);
        cr.moveTo(x1, y1);
        cr.lineTo(x2, y2);
        cr.stroke();
    }

    rect(x, y, w, h, fill = null, {op = 1, stroke = null, sw = 1, so = 1} = {}) {
        const cr = this.cr;
        cr.rectangle(x, y, w, h);
        if (fill) {
            this.set(fill, op);
            if (stroke)
                cr.fillPreserve();
            else
                cr.fill();
        }
        if (stroke) {
            cr.setLineWidth(sw);
            this.set(stroke, so);
            cr.stroke();
        }
    }

    // A row of separate cells, `lit` of `n` lit; from `hot` on, the lit ones are the active red.
    cells(x, y, n, lit, {cw = 9, ch = 14, gap = 3, on = this.c.ink, off = this.c.empty, hot = null} = {}) {
        for (let i = 0; i < n; i++) {
            let color = i < lit ? on : off;
            if (hot !== null && i >= hot && i < lit)
                color = this.c.neon;
            this.rect(x + i * (cw + gap), y, cw, ch, color);
        }
        return n * (cw + gap) - gap;
    }

    // A node: the face behind (offset, the volume), the face with its cut corner and
    // a lit edge, the code and the title with a hairline; a second contour inside
    // when `double`; solid when `active`.
    panel(x, y, w, h, {code = '', title = '', cut = 12, depth = 9, active = false, double = false} = {}) {
        const face = this.cut(x, y, w, h, cut, 'tr');
        const back = face.map(([a, b]) => [a + depth, b + depth]);
        if (active) {
            this.poly(back, {fill: this.c.red, fillOp: 0.18});
            this.poly(face, {fill: this.c.neon, fillOp: 0.94});
            if (code)
                this.text(x + 14, y + 26, code, {size: 15, fill: this.c.void, weight: 700, ls: 1.5});
            if (title)
                this.text(x + 14, y + 44, title, {size: 10, fill: this.c.void, weight: 500, ls: 1.5, op: 0.8});
            return;
        }
        this.poly(back, {fill: this.c.red, fillOp: 0.10});
        this.poly(face, {fill: this.c.red, fillOp: 0.24});
        this.poly([[x, y + h], [x, y], [x + w - cut, y], [x + w, y + cut]], {stroke: this.c.neon, strokeOp: 0.6, close: false});
        if (double)
            this.poly(this.cut(x + 6, y + 6, w - 12, h - 12, Math.max(cut - 4, 4), 'tr'), {stroke: this.c.neon, strokeOp: 0.28});
        if (code)
            this.text(x + 14, y + 26, code, {size: 15, fill: this.c.redLight, weight: 700, ls: 1.5});
        if (title)
            this.text(x + 14, y + 44, title, {size: 10, fill: this.c.steel, weight: 500, ls: 1.5});
        if (code || title)
            this.line(x + 14, y + 52, x + w - 30, y + 52);
    }

    // The two corner brackets (top-left and bottom-right).
    brackets(x, y, w, h, arm = 12, color = this.c.neon) {
        for (const [px, py, dx, dy] of [[x + 2, y + 2, 1, 1], [x + w - 2, y + h - 2, -1, -1]]) {
            this.poly([[px, py + dy * arm], [px, py], [px + dx * arm, py]], {stroke: color, sw: 2, close: false});
        }
    }
}
