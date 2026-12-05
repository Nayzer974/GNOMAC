// "Show Desktop": every window of the workspace steps aside (minimised), and the next call brings back the ones that were
// hidden, in the order they were stacked. Used by the hot corners and the click on the wallpaper.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

let hidden = [];

const inTheWay = window => !window.minimized && !window.skip_taskbar && window.can_minimize();

export function toggleDesktop() {
    const workspace = global.workspace_manager.get_active_workspace();
    const shown = global.display.sort_windows_by_stacking(workspace.list_windows().filter(inTheWay));
    if (shown.length) {
        hidden = shown;
        shown.forEach(window => window.minimize());
        return 'hidden';
    }
    // (a window closed since has no actor any more)
    const back = hidden.filter(window => window.get_compositor_private() && window.minimized);
    hidden = [];
    back.forEach(window => window.unminimize());
    if (back.length)
        Main.activateWindow(back.at(-1));
    return back.length ? 'restored' : 'nothing';
}

export function forgetDesktop() {
    hidden = [];
}
