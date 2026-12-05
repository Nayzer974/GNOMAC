// "Click wallpaper to reveal desktop" (macOS, System Settings > Desktop & Dock): a click on the bare wallpaper moves
// every window aside, the next one brings them back. A drag (rubber-band selection of the desktop icons) is not a click.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {desktopLayer} from '../lib/desktopLayer.js';
import {forgetDesktop, toggleDesktop} from '../lib/showDesktop.js';

export class DesktopClick {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._layer = null;
        this._onClick = () => {
            if (!Main.overview.visible)
                toggleDesktop();
        };
    }

    enable() {
        if (!this._settings.get_boolean('desktop-click-reveals'))
            return;
        this._layer = desktopLayer.acquire(this);
        this._layer.clickHandlers.add(this._onClick);
    }

    disable() {
        if (!this._layer)
            return;
        this._layer.clickHandlers.delete(this._onClick);
        desktopLayer.release(this);
        this._layer = null;
        forgetDesktop();
    }
}
