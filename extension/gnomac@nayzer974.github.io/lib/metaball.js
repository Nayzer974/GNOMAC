// The "drop" that joins two circles as they pull apart or come together (the second activity of the Dynamic Island
// leaving the island, then dropping back into it). Pure geometry (no gi:// import): tools/test-metaball.mjs.
//
// neckSegments(p1, r1, p2, r2) returns null when the circles are too far apart (or one is inside the other) for a
// neck, else {from, curve1, line, curve2}: start point, a cubic Bézier [c1, c2, end] to the other circle, the
// straight line across it, and the cubic back. Closing the path and filling it with the colour of the circles gives
// the bridge. The construction is the usual one for metaballs (tangent points of the two circles, handles
// perpendicular to the radii, shorter as the circles part).

const SPREAD = 0.5;    // how far the neck's tangent points open towards the far side
const HANDLE = 2.4;    // how long its curves are, in radii

const at = (p, r, angle) => [p[0] + r * Math.cos(angle), p[1] + r * Math.sin(angle)];

// `reach`: the distance, in sums of radii, beyond which the circles let go of each other.
export function neckSegments(p1, r1, p2, r2, reach = 2.4) {
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const d = Math.hypot(dx, dy);
    // Too far apart for a neck, or one circle inside the other.
    if (d >= (r1 + r2) * reach || d <= Math.abs(r1 - r2))
        return null;
    let u1 = 0;
    let u2 = 0;
    if (d < r1 + r2) {
        u1 = Math.acos(Math.min(1, Math.max(-1, (r1 * r1 + d * d - r2 * r2) / (2 * r1 * d))));
        u2 = Math.acos(Math.min(1, Math.max(-1, (r2 * r2 + d * d - r1 * r1) / (2 * r2 * d))));
    }
    const between = Math.atan2(dy, dx);
    const spread = Math.acos(Math.min(1, Math.max(-1, (r1 - r2) / d)));
    const a1 = between + u1 + (spread - u1) * SPREAD;
    const a2 = between - u1 - (spread - u1) * SPREAD;
    const a3 = between + Math.PI - u2 - (Math.PI - u2 - spread) * SPREAD;
    const a4 = between - Math.PI + u2 + (Math.PI - u2 - spread) * SPREAD;
    const p1a = at(p1, r1, a1);
    const p1b = at(p1, r1, a2);
    const p2a = at(p2, r2, a3);
    const p2b = at(p2, r2, a4);
    const total = r1 + r2;
    let k = Math.min(SPREAD * HANDLE, Math.hypot(p1a[0] - p2a[0], p1a[1] - p2a[1]) / total);
    k *= Math.min(1, (d * 2) / total);
    const h1 = r1 * k;
    const h2 = r2 * k;
    return {
        from: p1a,
        curve1: [at(p1a, h1, a1 - Math.PI / 2), at(p2a, h2, a3 + Math.PI / 2), p2a],
        line: p2b,
        curve2: [at(p2b, h2, a4 - Math.PI / 2), at(p1b, h1, a2 + Math.PI / 2), p1b],
    };
}
