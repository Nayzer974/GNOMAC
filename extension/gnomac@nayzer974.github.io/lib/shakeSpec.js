// The shake of a refused password (macOS: the password field shakes sideways). Pure: no gi:// import, so that node can test it. Three
// back-and-forths over SHAKE_MS, damped to nothing, so it ends exactly where it began.

export const SHAKE_MS = 240;
export const SHAKE_PX = 10;

// The sideways offset (px) `elapsedMs` after the refusal; 0 outside the shake.
export function shakeOffset(elapsedMs, amplitude = SHAKE_PX) {
    const t = elapsedMs / SHAKE_MS;
    if (t <= 0 || t >= 1)
        return 0;
    return amplitude * Math.sin(t * Math.PI * 6) * (1 - t);
}
