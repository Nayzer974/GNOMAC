// The backup part of the preferences (prefs.js): export every setting to a file and import the last export back (lib/settingsPort.js writes and reads,
// lib/settingsPortSpec.js decides what is left out and what is accepted). Imported by prefs.js, which runs in the preferences process: no shell import.
// Import asks first: the first press reads the newest export and says what it would do, the second one (within 8 s) does it.
import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {applyPlan, exportSettings, exportsDir, newestExport, readPlan} from './settingsPort.js';

const CONFIRM_SECONDS = 8;

export function addBackupPreferences(settings, {group, toast = () => {}, version = ''}) {
    const g = group('Sauvegarde des réglages',
        'Écrit tous tes réglages dans un fichier et relit le dernier. Ne sont jamais écrits : ta ville (météo et prière), ta position, tes rappels, ' +
        'la disposition des widgets, du bureau et de l’étagère (ils peuvent contenir des noms de fichiers) ni un chemin de fond d’écran.');
    const folder = exportsDir().replace(GLib.get_home_dir(), '~');

    const exportRow = new Adw.ActionRow({title: 'Exporter les réglages', subtitle: `Dans ${folder}, un fichier par export, jamais écrasé`});
    const exportButton = new Gtk.Button({label: 'Exporter', valign: Gtk.Align.CENTER});
    exportRow.add_suffix(exportButton);
    g.add(exportRow);

    const importRow = new Adw.ActionRow({title: 'Importer le dernier export', subtitle: 'Demande confirmation avant de changer quoi que ce soit'});
    const importButton = new Gtk.Button({label: 'Importer', valign: Gtk.Align.CENTER});
    importRow.add_suffix(importButton);
    g.add(importRow);

    let pending = null;
    let timer = 0;
    const base = path => path.split('/').pop();
    const clearPending = () => {
        pending = null;
        if (timer) {
            GLib.source_remove(timer);
            timer = 0;
        }
        importButton.label = 'Importer';
    };
    importRow.connect('destroy', clearPending);

    exportButton.connect('clicked', () => {
        try {
            const done = exportSettings(settings, {version});
            exportRow.subtitle = `Enregistré : ${base(done.path)} (${done.count} réglages, ${done.leftOut.length} privés écartés)`;
            toast('Réglages exportés');
        } catch (e) {
            exportRow.subtitle = `Échec : ${String(e.message ?? e).slice(0, 80)}`;
        }
    });

    importButton.connect('clicked', () => {
        try {
            if (pending) {
                const plan = pending;
                clearPending();
                const result = applyPlan(settings, plan);
                const refused = result.failed.length + plan.skipped.length;
                importRow.subtitle = `${result.applied} réglages appliqués${refused ? `, ${refused} refusés` : ''}`;
                toast('Réglages importés');
                return;
            }
            const path = newestExport();
            if (!path) {
                importRow.subtitle = `Aucun export dans ${folder}`;
                return;
            }
            const plan = readPlan(settings, path);
            if (plan.errors.length) {
                importRow.subtitle = plan.errors[0].toLowerCase();
            } else if (!plan.apply.length) {
                importRow.subtitle = `Rien à importer de ${base(path)}`;
            } else {
                pending = plan;
                importButton.label = 'Confirmer';
                importRow.subtitle = `${plan.apply.length} réglages de ${base(path)}${plan.skipped.length ? ` (${plan.skipped.length} ignorés)` : ''} : appuie encore pour confirmer`;
                timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, CONFIRM_SECONDS, () => {
                    timer = 0;
                    clearPending();
                    importRow.subtitle = 'Demande confirmation avant de changer quoi que ce soit';
                    return GLib.SOURCE_REMOVE;
                });
            }
        } catch (e) {
            clearPending();
            importRow.subtitle = `Échec : ${String(e.message ?? e).slice(0, 80)}`;
        }
    });

    return {exportRow, exportButton, importRow, importButton, isPending: () => !!pending};
}
