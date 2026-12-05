// Knows when the shell is closing. While it exits, the stage destroys the actors one after the other but
// GLib timers and repaints still fire: a clock label or the menu bar's boxes are then already disposed
// ("has been already disposed" and clutter_text_* criticals). Callbacks that run on a timer or a repaint
// ask `shellClosing()` first and do nothing once it is true.

let closing = false;
let ids = [];

export function watchShutdown() {
    closing = false;
    if (ids.length)
        return;
    const close = () => {
        closing = true;
    };
    ids = [[global.display, global.display.connect('closing', close)], [global, global.connect('shutdown', close)],
        [global.stage, global.stage.connect('destroy', close)]];
}

export function unwatchShutdown() {
    for (const [object, id] of ids)
        object.disconnect(id);
    ids = [];
}

export const shellClosing = () => closing;
