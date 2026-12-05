// Which windows get glass behind them (lib/windowGlassSpec.js).
import {matchesApp} from '../extension/gnomac@nayzer974.github.io/lib/windowGlassSpec.js';

let failed = 0;
const check = (label, cond) => {
    console.log(`${cond ? 'ok  ' : 'FAIL'} window glass: ${label}`);
    if (!cond)
        failed++;
};
check('kitty by its desktop id', matchesApp(['kitty'], ['kitty.desktop', null, null]));
check('by its WM class, whatever the case', matchesApp(['kitty'], [undefined, 'Kitty', null]));
check('an entry may be written with .desktop', matchesApp(['kitty.desktop'], ['kitty.desktop']));
check('a part of a name is not the name', !matchesApp(['kit'], ['kitty.desktop', 'kitty']));
check('another application is left alone', !matchesApp(['kitty'], ['org.gnome.Nautilus.desktop', 'org.gnome.Nautilus']));
check('an empty list or an empty entry matches nothing', !matchesApp([], ['kitty']) && !matchesApp([''], ['', null]));
console.log(failed ? `${failed} check(s) FAILED` : 'all window glass checks passed');
process.exit(failed ? 1 : 0);
