// The "Thème complet" group of the preferences window: the switch that turns a
// complete theme on and off (off gives GNOMAC's base look back), the list of
// themes, of which only ONE can be chosen (a radio group), and what to do with
// them: import a folder or an archive, export one as an archive, remove one of
// yours. Also the layout profile and the HUD ornaments of the theme in use.
// Like prayerPrefs.js it runs in the preferences process (GTK, no shell): it
// imports no shell module.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {exportTheme, importTheme, listThemes, removeTheme, userThemesDir} from './themeLibrary.js';

const PROFILES = [
    ['', 'Celui du thème'],
    ['corporate', 'CORPORATE : bureau sobre, pour le quotidien'],
    ['netrunner', 'NETRUNNER : terminal, réseau, outils techniques'],
    ['security', 'SECURITY : surveillance, diagnostics, alertes'],
];

const ARCHIVE_PATTERNS = ['*.tar.gz', '*.tgz', '*.tar.xz', '*.tar', '*.zip', '*.gnomac-theme'];

export function addThemePackPreferences(settings, {group, toggle}, extensionPath, openFolder, window) {
    const toast = title => window?.add_toast(new Adw.Toast({title, timeout: 5}));
    const pack = group('Thème complet',
        'Un thème complet remplace l’allure de GNOMAC : couleurs, verre, formes des coins, texte et vitesse. Un seul est actif à la fois ; ' +
        'éteint, GNOMAC retrouve son allure de base. Les réglages de couleur, d’angles et de texte plus bas ne servent alors pas.');
    toggle(pack, 'theme-pack-enabled', 'Utiliser un thème complet',
        'Raccourci : Super + Ctrl + N, ou « Retour au thème de base » dans Spotlight');

    toggle(pack, 'theme-terminal-sync', 'Appliquer aussi au terminal kitty',
        'GNOMAC écrit ~/.config/kitty/gnomac-theme.conf et l’inclut en dernier dans kitty.conf. Sans thème, ou coupé ici, tes propres couleurs kitty reviennent');

    // The layout profile: the theme's own, or one forced here.
    const profileRow = new Adw.ComboRow({title: 'Profil d’affichage',
        subtitle: 'Ce que le thème montre en plus : CORPORATE rien, NETRUNNER les étiquettes, SECURITY les repères et données sur les bords de l’écran',
        model: Gtk.StringList.new(PROFILES.map(([, label]) => label))});
    profileRow.selected = Math.max(0, PROFILES.findIndex(([key]) => key === settings.get_string('theme-profile')));
    profileRow.connect('notify::selected', () => settings.set_string('theme-profile', PROFILES[profileRow.selected][0]));
    pack.add(profileRow);
    toggle(pack, 'theme-ornaments', 'Repères HUD',
        'Index aux coins de l’écran, lignes fines et données réelles (machine, noyau, réseau) sur les bords, selon le profil');

    // The folder of your own themes, and importing.
    const folderRow = new Adw.ActionRow({title: 'Tes thèmes',
        subtitle: `${userThemesDir()} : un fichier .json, ou un dossier (theme.json + assets/) par thème. Format : docs/THEME-FORMAT.md`,
        subtitle_lines: 3});
    const refresh = new Gtk.Button({icon_name: 'view-refresh-symbolic', valign: Gtk.Align.CENTER, tooltip_text: 'Recharger la liste'});
    const open = new Gtk.Button({icon_name: 'folder-open-symbolic', valign: Gtk.Align.CENTER, tooltip_text: 'Ouvrir le dossier'});
    open.connect('clicked', () => {
        GLib.mkdir_with_parents(userThemesDir(), 0o755);
        openFolder(userThemesDir());
    });
    folderRow.add_suffix(refresh);
    folderRow.add_suffix(open);
    pack.add(folderRow);

    const importRow = new Adw.ActionRow({title: 'Importer un thème',
        subtitle: 'Un dossier ou une archive (.tar.gz, .zip, .gnomac-theme). Tout est vérifié avant la copie : images, polices, sons, styles et textes seulement, aucun programme ni lien',
        subtitle_lines: 3});
    const importFolder = new Gtk.Button({label: 'Dossier…', valign: Gtk.Align.CENTER});
    const importArchive = new Gtk.Button({label: 'Archive…', valign: Gtk.Align.CENTER});
    importRow.add_suffix(importFolder);
    importRow.add_suffix(importArchive);
    pack.add(importRow);

    let rows = [];
    let buttons = new Map();
    let syncing = false;

    const choose = id => {
        if (syncing)
            return;
        settings.set_string('theme-pack', id);
        settings.set_boolean('theme-pack-enabled', true);
    };

    const confirm = (heading, body, action, destructive, done) => {
        const dialog = new Adw.AlertDialog({heading, body});
        dialog.add_response('cancel', 'Annuler');
        dialog.add_response('ok', action);
        dialog.set_response_appearance('ok', destructive ? Adw.ResponseAppearance.DESTRUCTIVE : Adw.ResponseAppearance.SUGGESTED);
        dialog.set_default_response('cancel');
        dialog.connect('response', (_d, response) => {
            if (response === 'ok')
                done();
        });
        dialog.present(window ?? null);
    };

    const doImport = async (source, replace = false) => {
        const result = await importTheme(source, {replace});
        if (result.status === 'exists') {
            confirm('Remplacer ce thème ?', `Un thème « ${result.name} » (${result.id}) existe déjà chez toi. L’importer à nouveau le remplace.`,
                'Remplacer', true, () => doImport(source, true).catch(e => toast(`Import impossible : ${e.message}`)));
            return;
        }
        if (result.status === 'error') {
            toast(`Thème refusé : ${result.errors.slice(0, 2).join(' ; ')}`);
            return;
        }
        rebuild();
        toast(`Thème « ${result.name} » importé${result.skipped.length ? ` (${result.skipped.length} fichier(s) caché(s) ignoré(s))` : ''}`);
    };

    importFolder.connect('clicked', () => {
        const dialog = new Gtk.FileDialog({title: 'Importer un thème (dossier)'});
        dialog.select_folder(window ?? null, null, (d, result) => {
            let folder;
            try {
                folder = d.select_folder_finish(result);
            } catch {
                return; // closed without a choice
            }
            doImport(folder.get_path()).catch(e => toast(`Import impossible : ${e.message}`));
        });
    });
    importArchive.connect('clicked', () => {
        const filter = new Gtk.FileFilter({name: 'Archives de thème'});
        for (const pattern of ARCHIVE_PATTERNS)
            filter.add_pattern(pattern);
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);
        const dialog = new Gtk.FileDialog({title: 'Importer un thème (archive)', filters, default_filter: filter});
        dialog.open(window ?? null, null, (d, result) => {
            let file;
            try {
                file = d.open_finish(result);
            } catch {
                return;
            }
            doImport(file.get_path()).catch(e => toast(`Import impossible : ${e.message}`));
        });
    });

    const doExport = entry => {
        const dialog = new Gtk.FileDialog({title: `Exporter « ${entry.name} »`, initial_name: `${entry.id}.tar.gz`});
        dialog.save(window ?? null, null, (d, result) => {
            let file;
            try {
                file = d.save_finish(result);
            } catch {
                return;
            }
            exportTheme(entry, file.get_path())
                .then(() => toast(`Exporté : ${file.get_path()}`))
                .catch(e => toast(`Export impossible : ${e.message}`));
        });
    };

    const doRemove = entry => {
        const active = settings.get_boolean('theme-pack-enabled') && settings.get_string('theme-pack') === entry.id;
        if (active) {
            toast('C’est le thème en cours : choisis-en un autre ou reviens au thème de base avant de le supprimer');
            return;
        }
        confirm(`Supprimer « ${entry.name} » ?`, `${entry.dir ?? entry.file} sera effacé, avec ses fichiers. Exporte-le d’abord si tu veux le garder.`,
            'Supprimer', true, () => {
                try {
                    removeTheme(entry);
                    rebuild();
                    toast(`« ${entry.name} » supprimé`);
                } catch (e) {
                    toast(`Suppression impossible : ${e.message}`);
                }
            });
    };

    function rebuild() {
        for (const row of rows)
            pack.remove(row);
        rows = [];
        buttons = new Map();
        let first = null;
        for (const entry of listThemes(extensionPath)) {
            const where = entry.source === 'yours' ? (entry.dir ? 'dossier à toi' : 'à toi') : 'fourni';
            const row = new Adw.ActionRow({
                title: entry.name,
                subtitle: entry.theme
                    ? `${entry.description ? `${entry.description} · ` : ''}${entry.author ? `${entry.author} · ` : ''}${where}`
                    : `Thème inutilisable : ${entry.errors.join(' ; ')}`,
                subtitle_lines: 3,
            });
            if (entry.theme) {
                const radio = new Gtk.CheckButton({valign: Gtk.Align.CENTER});
                if (first)
                    radio.set_group(first);
                else
                    first = radio;
                radio.active = settings.get_string('theme-pack') === entry.id;
                radio.connect('toggled', () => {
                    if (radio.active)
                        choose(entry.id);
                });
                row.add_prefix(radio);
                row.activatable_widget = radio;
                buttons.set(entry.id, radio);
                const exportButton = new Gtk.Button({icon_name: 'document-save-as-symbolic', valign: Gtk.Align.CENTER,
                    tooltip_text: 'Exporter (archive)', css_classes: ['flat']});
                exportButton.connect('clicked', () => doExport(entry));
                row.add_suffix(exportButton);
            }
            if (entry.source === 'yours') {
                const removeButton = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER,
                    tooltip_text: 'Supprimer', css_classes: ['flat']});
                removeButton.connect('clicked', () => doRemove(entry));
                row.add_suffix(removeButton);
            }
            pack.add(row);
            rows.push(row);
        }
        if (!rows.length) {
            const empty = new Adw.ActionRow({title: 'Aucun thème trouvé', subtitle: `Importe un thème, ou dépose-le dans ${userThemesDir()}`});
            pack.add(empty);
            rows.push(empty);
        }
    }
    rebuild();
    refresh.connect('clicked', rebuild);

    // The choice changes from outside too (Spotlight, the shortcut).
    settings.connect('changed::theme-pack', () => {
        syncing = true;
        const radio = buttons.get(settings.get_string('theme-pack'));
        if (radio)
            radio.active = true;
        syncing = false;
    });
}
