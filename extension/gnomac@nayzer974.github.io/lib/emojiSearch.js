// Finding an emoji by its name or its keywords, as plain data (no gi:// import:
// tools/test-emoji.mjs runs it with node). lib/emojiData.js feeds it GTK's table.

const fold = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// One row of GTK's table: [codepoints, English name, localised name, English keywords, localised keywords, group].
// A 0 among the codepoints marks where a skin tone would go.
export function emojiEntry([codes, en, local, enWords, localWords]) {
    return {
        char: String.fromCodePoint(...codes.filter(c => c > 0)),
        name: local || en,
        names: [fold(local || ''), fold(en)],
        words: [...(localWords ?? []), ...(enWords ?? [])].map(fold),
    };
}

// The best matches first: the whole name, then the name's start, then a word of the name or a keyword.
export function searchEmoji(entries, query, limit = 8) {
    const q = fold(query.trim());
    if (!q)
        return [];
    const found = [];
    for (const entry of entries) {
        let rank = 0;
        if (entry.names.includes(q))
            rank = 4;
        else if (entry.names.some(n => n.startsWith(q)))
            rank = 3;
        else if (entry.words.includes(q) || entry.names.some(n => n.split(/[\s-]+/).some(w => w.startsWith(q))))
            rank = 2;
        else if (entry.words.some(w => w.startsWith(q)))
            rank = 1;
        if (rank)
            found.push([rank, found.length, entry]);
    }
    return found.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, limit).map(f => f[2]);
}

// ":sourire", "emoji sourire" or "émoji sourire" asks for emojis -> the words to search, or null.
export function emojiQuery(text) {
    const match = /^\s*(?::|(?:emoji|émoji)s?\s+)(.+)$/i.exec(text);
    return match ? match[1].trim() : null;
}
