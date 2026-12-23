const DEBUG_AON_LOOKUP = false;

const AON_SEARCH_URL = 'https://elasticsearch.aonprd.com/aon/_search';
const REQUEST_TIMEOUT_MS = 5000;
const BATCH_SIZE = 30;

// Session-only in-memory cache (never touches localStorage)
const sessionCache = {
    spells: new Map(),
    weapons: new Map(),
    armor: new Map(),
    shields: new Map(),
    equipment: new Map(),
    classes: new Map(), // normalized class key -> Map<normalizedFeatureName, level>
};

export function normalizeLookupName(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

function buildSearchCandidates(rawName) {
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

const FALLBACK_ARMOR = {
    "explorer's clothing": { ac: 0, dc: 5, cp: 0, sp: 0, str: 0, b: 0.1 },
    'padded armor': { ac: 1, dc: 3, cp: 0, sp: 0, str: 0, b: 0.1 },
    'leather armor': { ac: 1, dc: 4, cp: -1, sp: 0, str: 0, b: 1 },
    'studded leather armor': { ac: 2, dc: 3, cp: -1, sp: 0, str: 1, b: 1 },
    'studded leather': { ac: 2, dc: 3, cp: -1, sp: 0, str: 1, b: 1 },
    'chain shirt': { ac: 2, dc: 3, cp: -1, sp: 0, str: 1, b: 1, noisy: true },
    'hide armor': { ac: 3, dc: 2, cp: -2, sp: -5, str: 2, b: 2 },
    'scale mail': { ac: 3, dc: 2, cp: -2, sp: -5, str: 2, b: 2 },
    'chain mail': { ac: 4, dc: 1, cp: -2, sp: -5, str: 3, b: 2, noisy: true },
    'breastplate': { ac: 4, dc: 1, cp: -2, sp: -5, str: 3, b: 2 },
    'splint mail': { ac: 5, dc: 1, cp: -3, sp: -10, str: 3, b: 3 },
    'half plate': { ac: 5, dc: 1, cp: -3, sp: -10, str: 3, b: 3 },
    'full plate': { ac: 6, dc: 0, cp: -3, sp: -10, str: 4, b: 4 },
};

const FALLBACK_SHIELDS = {
    'buckler': { ac: 1, h: 3, hp: 6, b: 0.1 },
    'wooden shield': { ac: 2, h: 3, hp: 12, b: 1 },
    'steel shield': { ac: 2, h: 5, hp: 20, b: 1 },
    'tower shield': { ac: 2, h: 5, hp: 20, b: 4 },
    'fortress shield': { ac: 3, h: 6, hp: 24, b: 5 },
    'sturdy shield (minor)': { ac: 2, h: 8, hp: 64, b: 1 },
    'sturdy shield (lesser)': { ac: 2, h: 10, hp: 80, b: 1 },
    'sturdy shield (moderate)': { ac: 2, h: 13, hp: 104, b: 1 },
    'sturdy shield (greater)': { ac: 2, h: 15, hp: 120, b: 1 },
    'sturdy shield (major)': { ac: 2, h: 17, hp: 136, b: 1 },
    'sturdy shield (supreme)': { ac: 2, h: 20, hp: 160, b: 1 },
};

const FALLBACK_WEAPONS = {
    'dagger': { t: ['Agile', 'Finesse', 'Thrown 10 ft.', 'Versatile S'], b: 0.1 },
    'rapier': { t: ['Deadly d8', 'Disarm', 'Finesse'], b: 1 },
    'shortsword': { t: ['Agile', 'Finesse', 'Versatile S'], b: 0.1 },
    'longsword': { t: ['Versatile P'], b: 1 },
    'greatsword': { t: ['Versatile P'], b: 2 },
    'bastard sword': { t: ['Two-Hand d12'], b: 1 },
    'scimitar': { t: ['Forceful', 'Sweep'], b: 1 },
    'shortbow': { t: ['Deadly d10'], r: true, b: 1 },
    'longbow': { t: ['Deadly d10', 'Volley 30 ft.'], r: true, b: 2 },
    'crossbow': { r: true, b: 1 },
    'hand crossbow': { r: true, b: 0.1 },
    'sling': { t: ['Propulsive'], r: true, b: 0.1 },
    'staff': { t: ['Two-Hand d8'], b: 1 },
    'spear': { t: ['Thrown 20 ft.'], b: 1 },
    'longspear': { t: ['Reach'], b: 2 },
    'warhammer': { t: ['Shove'], b: 1 },
    'battle axe': { t: ['Sweep'], b: 1 },
    'greataxe': { t: ['Sweep'], b: 2 },
    'fist': { t: ['Agile', 'Finesse', 'Nonlethal', 'Unarmed'], b: 0 },
};

function findInFallback(fallbackMap, name) {
    if (!fallbackMap) return null;
    for (const candidate of buildSearchCandidates(name)) {
        if (fallbackMap[candidate]) return fallbackMap[candidate];
    }
    return null;
}

function hasSessionEntry(buckets, name) {
    for (const candidate of buildSearchCandidates(name)) {
        for (const b of buckets) {
            if (sessionCache[b].has(candidate)) return true;
        }
    }
    return false;
}

function compactAction(raw) {
    if (!raw) return '';
    let s = String(raw).toLowerCase().replace(/\s+/g, ' ').trim();

    // Normalize spelled-out action units first
    s = s
        .replace(/\b(?:single|one|1)[\s-]+actions?\b/g, '1')
        .replace(/\btwo[\s-]+actions?\b/g, '2')
        .replace(/\bthree[\s-]+actions?\b/g, '3')
        .replace(/\bfree[\s-]+actions?\b|^free$/g, 'F')
        .replace(/\breactions?\b/g, 'R');

    // Collapse action ranges (avoid matching numbers followed by time units like "2 to 2 rounds")
    s = s
        .replace(/\b1\s*,\s*2\s*,?\s*or\s*3\b/g, '1-3')
        .replace(/\b([123])\s+(?:to|-)\s+([123])\b(?!\s*(?:rd|round|min|minute|hr|hour|day)s?\b)/g, '$1-$2')
        .replace(/\b([123])\s+or\s+([123])\b(?!\s*(?:rd|round|min|minute|hr|hour|day)s?\b)/g, '$1/$2');

    // Shorten time units for the narrow Actions column
    s = s
        .replace(/\bminutes?\b/g, 'min')
        .replace(/\bhours?\b/g, 'hr')
        .replace(/\brounds?\b/g, 'rd');

    if (/^[123fr]$/i.test(s)) return s.toUpperCase();
    return s;
}

function parseBulk(raw) {
    if (raw == null || raw === '-' || raw === 0) return 0;
    if (String(raw).toUpperCase() === 'L') return 0.1;
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
}

/**
 * Extracts featureName -> level (1..20) from AoN class/archetype markdown.
 * Handles pipe tables, <row><column> XML tables, HTML <tr><td> tables, and feature headings.
 */
function parseClassFeaturesFromMarkdown(markdown = '') {
    const featureLevels = new Map();
    if (!markdown || typeof markdown !== 'string') return featureLevels;

    const cleanCell = (str) =>
        str
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // [Name](url) -> Name
            .replace(/<[^>]+>/g, ' ')
            .replace(/&#x27;|&#39;|&apos;/gi, "'")
            .replace(/&quot;/gi, '"')
            .replace(/&amp;/gi, '&')
            .replace(/\*+/g, '')
            .replace(/\s+/g, ' ')
            .trim();

    const parseOrdinalLevel = (cell) => {
        const m = cleanCell(cell).match(/^(\d{1,2})(?:st|nd|rd|th)?\b/i);
        if (!m) return null;
        const n = Number(m[1]);
        return n >= 1 && n <= 20 ? n : null;
    };

    const recordFeatures = (levelNum, cellText) => {
        if (levelNum == null) return;
        const cleaned = cleanCell(cellText);
        for (const part of cleaned.split(',')) {
            const norm = normalizeLookupName(part);
            if (!norm) continue;
            if (/^(ancestry and background|attribute boosts|ability boosts|initial proficiencies|skill increase|ancestry feat|general feat|skill feat|\w+ feat)$/.test(norm)) {
                continue;
            }
            if (!featureLevels.has(norm)) {
                featureLevels.set(norm, levelNum);
            }
        }
    };

    // 1. AoN <row><column>lvl</column><column>features</column></row> or <tr><td>...</td></tr>
    const tagRowRegex = /<(?:row|tr)[^>]*>\s*<(?:column|td|th)[^>]*>([\s\S]*?)<\/(?:column|td|th)>\s*<(?:column|td|th)[^>]*>([\s\S]*?)<\/(?:column|td|th)>[\s\S]*?<\/(?:row|tr)>/gi;
    let match;
    while ((match = tagRowRegex.exec(markdown)) !== null) {
        recordFeatures(parseOrdinalLevel(match[1]), match[2]);
    }

    // 2. Markdown pipe table lines: | 3rd | General feat, skill increase, will expertise |
    for (const line of markdown.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('|')) continue;
        const cells = trimmed.replace(/^\||\|$/g, '').split('|');
        if (cells.length >= 2) {
            recordFeatures(parseOrdinalLevel(cells[0]), cells[1]);
        }
    }

    // 3. <title level="2|3" right="... 3">Feature Name</title> (skip H1 page title)
    const rightAttrRegex = /<title([^>]*)>([\s\S]*?)<\/title>/gi;
    while ((match = rightAttrRegex.exec(markdown)) !== null) {
        const attrs = match[1] || '';
        if (/\blevel=["']?1["']?/i.test(attrs)) continue;
        const rightMatch = attrs.match(/\bright="[^"]*?\b(\d{1,2})(?:st|nd|rd|th)?\b[^"]*"/i);
        if (!rightMatch) continue;
        const lvl = Number(rightMatch[1]);
        const norm = normalizeLookupName(cleanCell(match[2]));
        if (norm && lvl >= 1 && lvl <= 20 && !featureLevels.has(norm)) {
            featureLevels.set(norm, lvl);
        }
    }

    // 4. Feature headers followed closely by "Level X"
    const headingRegex = /(?:^#{2,4}\s*([^\n<]+)|<title[^>]*>([^<]+)<\/title>)\s*(?:[\r\n]+\s*|<traits[\s\S]*?<\/traits>\s*)*(?:\*{0,2}Level\s+(\d{1,2})\b|\([^)]*Level\s+(\d{1,2})\))/gim;
    while ((match = headingRegex.exec(markdown)) !== null) {
        const title = cleanCell(match[1] || match[2] || '');
        const lvl = Number(match[3] || match[4]);
        const norm = normalizeLookupName(title);
        if (norm && lvl >= 1 && lvl <= 20 && !featureLevels.has(norm)) {
            featureLevels.set(norm, lvl);
        }
    }

    return featureLevels;
}

function transformDoc(doc) {
    const cat = doc.category;
    const traits = Array.isArray(doc.trait) ? doc.trait : (Array.isArray(doc.trait_raw) ? doc.trait_raw : []);
    const lowerTraits = traits.map(t => String(t).toLowerCase());

    if (cat === 'spell' || cat === 'ritual') {
        return { bucket: 'spells', data: { a: compactAction(doc.actions) } };
    }
    if (cat === 'weapon') {
        return {
            bucket: 'weapons',
            data: {
                t: traits,
                b: parseBulk(doc.bulk),
                ...(String(doc.weapon_type || '').toLowerCase() === 'ranged' ? { r: true } : {}),
            },
        };
    }
    if (cat === 'armor') {
        return {
            bucket: 'armor',
            data: {
                ac: Number(doc.ac) || 0,
                dc: doc.dex_cap != null ? Number(doc.dex_cap) : null,
                cp: Number(doc.check_penalty) || 0,
                sp: Number(doc.speed_penalty) || 0,
                str: Number(doc.strength) || 0,
                b: parseBulk(doc.bulk),
                ...(lowerTraits.includes('noisy') ? { noisy: true } : {}),
            },
        };
    }
    if (cat === 'shield') {
        return {
            bucket: 'shields',
            data: {
                ac: Number(doc.ac) || 2,
                h: Number(doc.hardness) || 0,
                hp: Number(doc.hp) || 0,
                b: parseBulk(doc.bulk),
            },
        };
    }
    if (cat === 'equipment') {
        const isConsumable =
            lowerTraits.includes('consumable') ||
            /consumable|ammunition|elixir|potion|scroll|snare|talisman|bomb/i.test(doc.item_category || '');
        const isInvested = lowerTraits.includes('invested');
        const isWorn = isInvested || /worn|apex/i.test(doc.item_category || '');

        return {
            bucket: 'equipment',
            data: {
                k: isConsumable ? 'c' : (isWorn ? 'w' : 'h'),
                b: parseBulk(doc.bulk),
                ...(isInvested ? { inv: 1 } : {}),
            },
        };
    }
    if (cat === 'class' || cat === 'archetype') {
        const parsed = parseClassFeaturesFromMarkdown(doc.markdown || doc.text || '');
        if (DEBUG_AON_LOOKUP && cat === 'class' && parsed.size === 0) {
            console.warn(`[PF2e Class Parse] 0 features extracted from class "${doc.name}". Markdown:`, doc.markdown);
        }
        return { bucket: 'classes', data: parsed };
    }
    return null;
}

async function queryAoNBatch(names, categories, includeMarkdown = false) {
    const shouldClauses = names.flatMap(name => [
        { match: { name: { query: name, operator: 'and' } } },
        { match: { legacy_name: { query: name, operator: 'and' } } },
    ]);

    const sourceFields = [
        'name',
        'legacy_name',
        'category',
        'actions',
        'bulk',
        'trait',
        'trait_raw',
        'ac',
        'dex_cap',
        'check_penalty',
        'speed_penalty',
        'strength',
        'hardness',
        'hp',
        'weapon_type',
        'item_category',
    ];
    if (includeMarkdown) {
        sourceFields.push('markdown', 'text');
    }

    const body = {
        size: includeMarkdown ? 20 : 200,
        _source: sourceFields,
        query: {
            bool: {
                filter: [
                    { terms: { category: categories } },
                    { term: { exclude_from_search: false } },
                ],
                must_not: [{ exists: { field: 'remaster_id' } }],
                should: shouldClauses,
                minimum_should_match: 1,
            },
        },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(AON_SEARCH_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        return (json?.hits?.hits || []).map(h => h._source).filter(Boolean);
    } finally {
        clearTimeout(timer);
    }
}

async function fetchMissingGroup(names, categories, targetBuckets, querySummary, includeMarkdown = false, cacheKeyPrefix = '') {
    const unique = Array.from(new Set(names.map(n => String(n || '').trim()).filter(Boolean)));
    if (unique.length === 0) return;

    for (let i = 0; i < unique.length; i += BATCH_SIZE) {
        const chunk = unique.slice(i, i + BATCH_SIZE);
        const docs = await queryAoNBatch(chunk, categories, includeMarkdown);
        querySummary?.rawDocs.push(...docs);

        const docByName = new Map();
        for (const doc of docs) {
            const transformed = transformDoc(doc);
            if (!transformed || !targetBuckets.includes(transformed.bucket)) continue;

            const entry = { transformed, docName: doc.name };
            const primary = normalizeLookupName(doc.name);
            if (primary && !docByName.has(primary)) docByName.set(primary, entry);

            const legacy = normalizeLookupName(doc.legacy_name);
            if (legacy && !docByName.has(legacy)) docByName.set(legacy, entry);
        }

        for (const rawName of chunk) {
            const norm = normalizeLookupName(rawName);
            const cacheKey = `${cacheKeyPrefix}${norm}`;
            let matched = false;

            for (const candidate of buildSearchCandidates(rawName)) {
                const hit = docByName.get(candidate);
                if (hit) {
                    sessionCache[hit.transformed.bucket].set(cacheKey, hit.transformed.data);
                    querySummary?.matched.push({
                        bucket: hit.transformed.bucket,
                        query: rawName,
                        matchedAs: `${hit.docName} (${categories.join('/')})`,
                        data: hit.transformed.bucket === 'classes'
                            ? Object.fromEntries(hit.transformed.data)
                            : hit.transformed.data,
                    });
                    matched = true;
                    break;
                }
            }

            if (!matched) {
                sessionCache[targetBuckets[0]].set(cacheKey, { _miss: true });
                querySummary?.unmatched.push({ categories, query: rawName });
            }
        }
    }
}

function parseClassNames(classStr, dualClassStr) {
    const classes = [];
    const archetypes = [];
    for (const raw of [classStr, dualClassStr]) {
        if (!raw) continue;
        const match = String(raw).match(/^([^(]+?)(?:\s*\(([^)]+)\))?$/);
        if (match?.[1]?.trim()) classes.push(match[1].trim());
        if (match?.[2]?.trim()) archetypes.push(match[2].trim());
    }
    return {
        classes: Array.from(new Set(classes)),
        archetypes: Array.from(new Set(archetypes)),
    };
}

export async function resolvePF2eEntities({ className = '', dualClass = '', spells = [], weapons = [], armor = [], equipment = [] } = {}) {
    const { classes: baseClasses, archetypes: subArchetypes } = parseClassNames(className, dualClass);
    const classCacheKeys = [
        ...baseClasses.map(n => ({ name: n, category: 'class', cacheKey: `class:${normalizeLookupName(n)}` })),
        ...subArchetypes.map(n => ({ name: n, category: 'archetype', cacheKey: `archetype:${normalizeLookupName(n)}` })),
    ];

    const missingBaseClasses = baseClasses.filter(n => !sessionCache.classes.has(`class:${normalizeLookupName(n)}`));
    const missingArchetypes = subArchetypes.filter(n => !sessionCache.classes.has(`archetype:${normalizeLookupName(n)}`));

    const missingSpells = spells.filter(n => !hasSessionEntry(['spells'], n));
    const missingWeapons = weapons.filter(
        n => !findInFallback(FALLBACK_WEAPONS, n) && !hasSessionEntry(['weapons'], n)
    );
    const missingArmor = armor.filter(
        n => !findInFallback(FALLBACK_ARMOR, n) && !hasSessionEntry(['armor', 'shields'], n)
    );
    const missingEquipment = equipment.filter(
        n =>
            !findInFallback(FALLBACK_SHIELDS, n) &&
            !findInFallback(FALLBACK_ARMOR, n) &&
            !hasSessionEntry(['equipment', 'shields', 'armor'], n)
    );

    const querySummary = DEBUG_AON_LOOKUP
        ? { rawDocs: [], matched: [], unmatched: [] }
        : null;

    const tasks = [];
    if (missingBaseClasses.length) {
        tasks.push(fetchMissingGroup(missingBaseClasses, ['class'], ['classes'], querySummary, true, 'class:'));
    }
    if (missingArchetypes.length) {
        tasks.push(fetchMissingGroup(missingArchetypes, ['archetype'], ['classes'], querySummary, true, 'archetype:'));
    }
    if (missingSpells.length) {
        tasks.push(fetchMissingGroup(missingSpells, ['spell', 'ritual'], ['spells'], querySummary));
    }
    if (missingWeapons.length) {
        tasks.push(fetchMissingGroup(missingWeapons, ['weapon'], ['weapons'], querySummary));
    }
    if (missingArmor.length) {
        tasks.push(fetchMissingGroup(missingArmor, ['armor', 'shield'], ['armor', 'shields'], querySummary));
    }
    if (missingEquipment.length) {
        tasks.push(fetchMissingGroup(missingEquipment, ['equipment', 'shield', 'armor'], ['equipment', 'shields', 'armor'], querySummary));
    }

    if (tasks.length > 0) {
        try {
            await Promise.all(tasks);

            if (DEBUG_AON_LOOKUP && querySummary) {
                console.groupCollapsed(
                    `[PF2e Live Lookup] AoN returned ${querySummary.rawDocs.length} doc(s) — ${querySummary.matched.length} matched, ${querySummary.unmatched.length} unmatched`
                );
                console.log('Raw AoN documents:', querySummary.rawDocs);
                if (querySummary.matched.length > 0) {
                    console.table(
                        querySummary.matched.map(({ bucket, query, matchedAs, data }) => ({
                            bucket,
                            query,
                            matchedAs,
                            data: JSON.stringify(data),
                        }))
                    );
                }
                if (querySummary.unmatched.length > 0) {
                    console.warn('Unmatched queries (using fallbacks/heuristics):', querySummary.unmatched);
                }
                console.groupEnd();
            }
        } catch (err) {
            console.warn('[PF2e Live Lookup] Live AoN lookup unavailable; continuing with fallback rules:', err.message);
        }
    }

    // Merge feature-level maps for the requested classes/archetypes
    const activeClassFeatureLevels = new Map();
    for (const { cacheKey } of classCacheKeys) {
        const entry = sessionCache.classes.get(cacheKey);
        if (entry instanceof Map) {
            for (const [featKey, lvl] of entry.entries()) {
                if (!activeClassFeatureLevels.has(featKey)) {
                    activeClassFeatureLevels.set(featKey, lvl);
                }
            }
        }
    }

    if (DEBUG_AON_LOOKUP && classCacheKeys.length > 0) {
        console.log(
            `[PF2e Class Features Map] (${classCacheKeys.map(k => k.name).join(', ')}) -> ${activeClassFeatureLevels.size} feature(s):`,
            Object.fromEntries(activeClassFeatureLevels)
        );
    }

    const findEntry = (bucket, fallbackMap, name) => {
        for (const candidate of buildSearchCandidates(name)) {
            const cached = sessionCache[bucket].get(candidate);
            if (cached && !cached._miss) return cached;
            if (fallbackMap && fallbackMap[candidate]) return fallbackMap[candidate];
        }
        return null;
    };

    return {
        findSpell: (name) => findEntry('spells', null, name),
        findArmor: (name) => findEntry('armor', FALLBACK_ARMOR, name),
        findShield: (name) => findEntry('shields', FALLBACK_SHIELDS, name),
        findWeapon: (name) => findEntry('weapons', FALLBACK_WEAPONS, name),
        findEquipment: (name) => findEntry('equipment', null, name),
        findClassFeatureLevel: (name) => {
            for (const candidate of buildSearchCandidates(name)) {
                if (activeClassFeatureLevels.has(candidate)) {
                    return activeClassFeatureLevels.get(candidate);
                }
            }
            return null;
        },
    };
}