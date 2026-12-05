// Emoji search (lib/emojiSearch.js) on rows shaped like GTK's table.
import {emojiEntry, emojiQuery, searchEmoji} from '../extension/gnomac@nayzer974.github.io/lib/emojiSearch.js';

let failed = 0;
const check = (label, cond, detail = '') => {
    console.log(`${cond ? 'ok  ' : 'FAIL'} emoji: ${label}${cond ? '' : ` ${detail}`}`);
    if (!cond)
        failed++;
};
const table = [
    [[128512], 'grinning face', 'visage rieur', ['face', 'grin'], ['joyeux', 'rire'], 0],
    [[128293], 'fire', 'feu', ['flame'], ['flamme'], 0],
    [[128075, 0], 'waving hand', 'signe de la main', ['wave'], ['salut'], 0],
    [[127881], 'party popper', 'cotillons', ['celebration'], ['fête'], 0],
].map(emojiEntry);
const first = q => searchEmoji(table, q)[0]?.char;

check('by the French name', first('feu') === '🔥', first('feu'));
check('by the English name', first('fire') === '🔥');
check('by a keyword, accents ignored', first('fete') === '🎉', first('fete'));
check('by the start of a word', first('visa') === '😀');
check('the skin tone slot is dropped', first('salut') === '👋', JSON.stringify(first('salut')));
check('nothing for nothing', searchEmoji(table, '  ').length === 0 && searchEmoji(table, 'zzz').length === 0);
check('":x" asks for emojis', emojiQuery(':feu') === 'feu');
check('so do "emoji x" and "émoji x"', emojiQuery('emoji feu') === 'feu' && emojiQuery('Émojis  fête') === 'fête');
check('an ordinary search does not', emojiQuery('feu') === null && emojiQuery('emoji') === null);

console.log(failed ? `${failed} check(s) FAILED` : 'all emoji checks passed');
process.exit(failed ? 1 : 0);
