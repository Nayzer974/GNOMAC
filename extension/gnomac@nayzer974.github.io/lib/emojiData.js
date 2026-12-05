// GTK's emoji table (names and keywords in English and in the user's language), read once on the first search.
// It ships with GTK 4 as one resource per language; without it Spotlight simply offers no emojis.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {emojiEntry} from './emojiSearch.js';

const DIR = '/usr/share/gtk-4.0/emoji';
let entries = null;

export function emojiEntries() {
    if (entries)
        return entries;
    entries = [];
    const languages = [...GLib.get_language_names().map(l => l.split(/[_.@]/)[0]), 'fr', 'de'];
    for (const language of languages) {
        const path = `${DIR}/${language}.gresource`;
        if (!GLib.file_test(path, GLib.FileTest.EXISTS))
            continue;
        try {
            const bytes = Gio.Resource.load(path).lookup_data(`/org/gtk/libgtk/emoji/${language}.data`, Gio.ResourceLookupFlags.NONE);
            const table = GLib.Variant.new_from_bytes(new GLib.VariantType('a(aussasasu)'), bytes, true);
            for (let i = 0; i < table.n_children(); i++)
                entries.push(emojiEntry(table.get_child_value(i).recursiveUnpack()));
            break;
        } catch (e) {
            logError(e, `GNOMAC emojis: cannot read ${path}`);
        }
    }
    return entries;
}
