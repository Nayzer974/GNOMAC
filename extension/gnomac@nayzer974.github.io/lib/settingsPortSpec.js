// Export and import of GNOMAC's settings (lib/settingsPort.js does the reading and writing). Pure: no gi:// import, so that node can test it.
//
// The file: {format: 1, app: 'gnomac', version, created, settings: {key: {type, value}}, left_out: [key]}. `value` is the GVariant text of the
// setting, `type` its GVariant type. What is never exported, and never imported even when a file holds it: the state of this machine (what
// is new since the last update) and whatever can place or name the owner: the weather city, the place of the prayer times (a city and its
// coordinates), reminders, the layout of the widgets (which can hold a city and notes), the layout of the desktop icons and the shelf of the
// island (names and paths of files), a wallpaper path. What was left out is listed in the file (`left_out`), not hidden.
// An import is a plan first: what would be applied, what is skipped and why; nothing is trusted (size, type, key).

export const FORMAT = 1;
const MAX_KEYS = 200;
const MAX_VALUE = 8192;

export const PRIVATE_KEYS = [
    'widget-weather-city', 'widget-reminders', 'widgets-layout', 'prayer-city', 'prayer-latitude', 'prayer-longitude', 'desktop-icons-layout',
    'island-shelf', 'login-wallpaper', 'whatsnew-seen', 'update-latest', 'update-dismissed', 'focus-previous',
];

export const isPrivate = key => key.endsWith('-previous') || PRIVATE_KEYS.includes(key);   // (a "-previous" note is a backup of something else)

// entries: [{key, type, text}] as read from the settings.
export function buildExport(entries, {version = '', created = ''} = {}) {
    const settings = {};
    const leftOut = [];
    for (const {key, type, text} of entries) {
        if (isPrivate(key))
            leftOut.push(key);
        else
            settings[key] = {type, value: text};
    }
    return {format: FORMAT, app: 'gnomac', version, created, settings, left_out: leftOut};
}

// known: {key: type} of the schema in use. Returns {apply: [{key, type, text}], skipped: [{key, reason}], errors: [text]}.
export function planImport(doc, known) {
    const plan = {apply: [], skipped: [], errors: []};
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        plan.errors.push('CE N\'EST PAS UN FICHIER DE RÉGLAGES');
        return plan;
    }
    if (doc.app !== 'gnomac')
        plan.errors.push('CE FICHIER N\'EST PAS DE GNOMAC');
    if (doc.format !== FORMAT)
        plan.errors.push(`FORMAT ${JSON.stringify(doc.format)} NON PRIS EN CHARGE`);
    if (!doc.settings || typeof doc.settings !== 'object' || Array.isArray(doc.settings))
        plan.errors.push('AUCUN RÉGLAGE DANS CE FICHIER');
    if (plan.errors.length)
        return plan;
    const keys = Object.keys(doc.settings);
    if (keys.length > MAX_KEYS) {
        plan.errors.push(`TROP DE RÉGLAGES (${keys.length}, AU PLUS ${MAX_KEYS})`);
        return plan;
    }
    for (const key of keys) {
        const entry = doc.settings[key];
        if (isPrivate(key)) {
            plan.skipped.push({key, reason: 'PRIVÉ : JAMAIS IMPORTÉ'});
        } else if (!(key in known)) {
            plan.skipped.push({key, reason: 'RÉGLAGE INCONNU'});
        } else if (!entry || typeof entry !== 'object' || typeof entry.type !== 'string' || typeof entry.value !== 'string') {
            plan.skipped.push({key, reason: 'ENTRÉE ILLISIBLE'});
        } else if (entry.type !== known[key]) {
            plan.skipped.push({key, reason: 'TYPE DIFFÉRENT'});
        } else if (entry.value.length > MAX_VALUE) {
            plan.skipped.push({key, reason: 'VALEUR TROP LONGUE'});
        } else {
            plan.apply.push({key, type: entry.type, text: entry.value});
        }
    }
    return plan;
}
