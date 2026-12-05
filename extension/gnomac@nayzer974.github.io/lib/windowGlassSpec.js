// Which windows get glass behind them (modules/windowGlass.js), as plain data (no gi:// import: tools/test-window-glass.mjs
// runs it with node).

const fold = name => (name ?? '').toLowerCase().replace(/\.desktop$/, '');

// wanted: the setting's entries ("kitty", "org.gnome.Console"…); names: what the window answers to (application id,
// WM class, GTK application id). The whole name or nothing: "kit" is not kitty.
export function matchesApp(wanted, names) {
    const known = names.map(fold).filter(Boolean);
    return wanted.map(fold).filter(Boolean).some(entry => known.includes(entry));
}
