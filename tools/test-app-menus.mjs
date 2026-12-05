// The menus of particular applications (lib/appMenuSpec.js): the right application gets them, nobody else.
import {APP_MENUS, appMenusFor} from '../extension/gnomac@nayzer974.github.io/lib/appMenuSpec.js';

let failed = 0;
const check = (label, cond, detail = '') => {
    console.log(`${cond ? 'ok  ' : 'FAIL'} app menus: ${label}${cond ? '' : ` ${detail}`}`);
    if (!cond)
        failed++;
};
const titles = id => appMenusFor(id).map(m => m.title[0]).join(',');

for (const [id, expected] of [
    ['code.desktop', 'Selection,Go,Run'], ['com.visualstudio.code.desktop', 'Selection,Go,Run'], ['code-oss.desktop', 'Selection,Go,Run'],
    ['sublime_text.desktop', 'Goto'], ['org.kde.kate.desktop', 'Go'], ['vlc.desktop', 'Playback,Audio'], ['org.videolan.VLC.desktop', 'Playback,Audio'],
    ['libreoffice-writer.desktop', 'Insert,Format'], ['org.libreoffice.LibreOffice.calc.desktop', 'Insert,Format'], ['libreoffice-impress.desktop', 'Slide Show,Format'],
    ['org.gimp.GIMP.desktop', 'Select,Layer'], ['gimp.desktop', 'Select,Layer'], ['org.kde.krita.desktop', 'Select,Layer'], ['org.inkscape.Inkscape.desktop', 'Object'],
    ['org.kde.dolphin.desktop', 'Go'], ['discord.desktop', 'Go'], ['com.discordapp.Discord.desktop', 'Go'], ['org.telegram.desktop.desktop', 'Chats'],
])
    check(`${id} gets ${expected}`, titles(id) === expected, titles(id));

for (const id of ['org.gnome.Characters.desktop', 'unicode.desktop', 'org.gnome.Console.desktop', 'libreoffice-draw.desktop', 'xcode.desktop', '', undefined])
    check(`${id} gets none of them`, appMenusFor(id).length === 0, titles(id));

const entries = APP_MENUS.flatMap(([, menus]) => menus.flatMap(m => m.items.filter(Boolean)));
check('every entry has both languages and a shortcut', entries.every(e => e.length === 3 && e.every(v => typeof v === 'string' && v)));
check('every shortcut is modifiers then one key', entries.every(e => /^((ctrl|shift|alt|super)\+)*[A-Za-z0-9_]+$/.test(e[2])), JSON.stringify(entries.filter(e => !/^((ctrl|shift|alt|super)\+)*[A-Za-z0-9_]+$/.test(e[2]))));

console.log(failed ? `${failed} check(s) FAILED` : 'all app menu checks passed');
process.exit(failed ? 1 : 0);
