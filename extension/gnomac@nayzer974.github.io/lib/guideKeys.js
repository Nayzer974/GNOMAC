// The keys the Guide prints (lib/guide.js): they are read from the settings, so that a shortcut the owner changed is the one the Guide shows (they
// used to be text written by hand). Pure: no gi:// import, so that node can test it, against the schema, that with the settings as shipped the
// Guide says exactly what it always said. A setting that cannot be read gives null and the caller keeps the Guide's own text.
// guide row id -> the settings keys it shows, in the order they are told.
export const LIVE_ROWS = {
    'tile-arrows': ['tile-left', 'tile-right', 'tile-top', 'tile-bottom'],
    'tile-fill': ['tile-fill'],
    'tile-center': ['tile-center'],
    'layout': ['layout-shortcut'],
    'stage-manager': ['stage-manager-shortcut'],
    'mission-control': ['mission-control-shortcut'],
    'quit': ['quit-shortcut'],
    'force-quit': ['force-quit-shortcut'],
    'spotlight': ['spotlight-shortcut'],
    'wallpaper': ['wallpaper-shortcut'],
};

const MODIFIER_ORDER = [['Control', '⌃'], ['Alt', '⌥'], ['Shift', '⇧'], ['Super', '⌘']];
const MODIFIER_NAMES = {Control: 'Control', Primary: 'Control', Alt: 'Alt', Meta: 'Alt', Shift: 'Shift', Super: 'Super'};
const KEYS = {Left: '←', Right: '→', Up: '↑', Down: '↓', Return: '↩', space: 'Space', Tab: '⇥', Escape: 'Esc', BackSpace: '⌫', Delete: '⌦', comma: ',', period: '.'};

// "<Super><Control>c" -> { mods: "⌃⌘", key: "C" }; a modifier alone has no key.
function parse(accel) {
    const match = /^((?:<[A-Za-z]+>)*)(.*)$/.exec(String(accel ?? '').trim());
    const name = match?.[2] ?? '';
    if (!name)
        return null;
    const held = new Set([...(match[1] ?? '').matchAll(/<([A-Za-z]+)>/g)].map(m => MODIFIER_NAMES[m[1]]).filter(Boolean));
    return {mods: MODIFIER_ORDER.filter(([n]) => held.has(n)).map(([, glyph]) => glyph).join(''), key: KEYS[name] ?? (name.length === 1 ? name.toUpperCase() : name)};
}

// "<Super><Control>c" -> "⌃⌘ C" (macOS order); '' when there is no shortcut.
export function glyphLabel(accel) {
    const p = parse(accel);
    if (!p)
        return '';
    return p.mods ? `${p.mods} ${p.key}` : p.key;
}

// The text of a guide row, or null when its settings cannot be read. `read(key)` gives the list of accelerators of a settings key; `none` is what
// an empty binding says (the caller gives it in the language of the session: this file has no gi:// import).
export function labelFor(id, read, none = 'aucun raccourci') {
    const keys = LIVE_ROWS[id];
    if (!keys)
        return null;
    let lists;
    try {
        lists = keys.map(key => read(key));
    } catch {
        return null;
    }
    if (lists.some(list => !Array.isArray(list)))
        return null;
    const told = lists.map(list => list.map(glyphLabel).filter(Boolean));
    if (id !== 'tile-arrows')
        return told[0].length ? told[0].join('  ·  ') : none;
    // the four arrows: while they share their modifiers they are told once ("⌃⌘ ←  →  ↑  ↓"), otherwise each with its own
    const parsed = lists.map(list => (list.length === 1 ? parse(list[0]) : null));
    if (parsed.every(p => p) && new Set(parsed.map(p => p.mods)).size === 1)
        return `${parsed[0].mods} ${parsed.map(p => p.key).join('  ')}`.trim();
    return told.map(list => (list.length ? list.join(' / ') : none)).join('  ·  ');
}
