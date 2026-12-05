// The small words of a complete theme's HUD, decided by pure functions (no GNOME
// library: tools/test-hud-text.mjs tests them with node): the identifier of a
// widget, the category of a notification, the role of an app in the dock.

// A stable code for a title ("WG-47"): an identifier, as on a panel of
// equipment. The same title always gets the same one.
export function moduleCode(text) {
    let sum = 0;
    for (const c of String(text))
        sum = (sum * 31 + c.charCodeAt(0)) % 9000;
    return `WG-${String(10 + (sum % 90))}`;
}

// What kind of notification this is, from the app that sent it and its words.
export function notificationCategory(source, title) {
    const text = `${source ?? ''} ${title ?? ''}`.toLowerCase();
    const kinds = [
        ['SECURITY EVENT', /secur|sécur|firewall|pare-feu|vpn|ssh|auth|password|mot de passe|connexion|connection|intrusion|alert/],
        ['TRANSFER', /download|télécharg|transfer|upload|copy|copie/],
        ['SYSTEM UPDATE', /update|mise à jour|upgrade|install|package|paquet/],
        ['POWER', /battery|batterie|power|énergie|charge/],
        ['DEVICE', /bluetooth|usb|device|périphérique|disk|disque|wi-?fi/],
        ['MESSAGE', /message|mail|chat|discord|signal|telegram|slack|call|appel/],
    ];
    return kinds.find(([, re]) => re.test(text))?.[0] ?? 'SYSTEM SIGNAL';
}

// The role of an app, to look up the name a theme gives it (`labels.files`…):
// 'files', 'terminal', 'browser', 'settings', 'editor', 'monitor', or ''.
export function appRole(appId) {
    const id = String(appId ?? '').toLowerCase();
    const roles = [
        ['files', /nautilus|files|dolphin|thunar|nemo/],
        ['terminal', /console|terminal|kitty|alacritty|foot|konsole|wezterm/],
        ['browser', /firefox|chrom|brave|epiphany|librewolf|zen/],
        ['settings', /settings|control-center|systemsettings/],
        ['editor', /texteditor|gedit|kate|code|neovim|gvim/],
        ['monitor', /monitor|missioncenter|btop|htop/],
    ];
    return roles.find(([, re]) => re.test(id))?.[0] ?? '';
}
