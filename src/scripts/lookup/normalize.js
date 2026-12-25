export function normalizeLookupName(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

export function buildSearchCandidates(rawName) {
    const base = normalizeLookupName(rawName);
    if (!base) return [];

    const candidates = new Set([base]);

    const noRunePrefix = base
        .replace(/^\+\d+\s+(?:(?:greater|major)\s+striking\s+|striking\s+|resilient\s+)?/i, '')
        .trim();
    if (noRunePrefix) candidates.add(noRunePrefix);

    const prefixMatch = base.match(/^(minor|lesser|moderate|greater|major|true)\s+(.+)$/);
    if (prefixMatch) {
        candidates.add(`${prefixMatch[2]} (${prefixMatch[1]})`);
        candidates.add(prefixMatch[2]);
    }

    const parenMatch = base.match(/^(.+?)\s*\(([^)]+)\)$/);
    if (parenMatch) {
        candidates.add(`${parenMatch[2]} ${parenMatch[1]}`);
        candidates.add(parenMatch[1].trim());
    }

    return Array.from(candidates);
}