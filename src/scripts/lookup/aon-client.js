import { normalizeLookupName, buildSearchCandidates } from './normalize.js';
import { parseAoNClassFeaturesFromMarkdown } from './aon-class-parser.js';

export const DEBUG_AON_LOOKUP = false;

const AON_SEARCH_URL = 'https://elasticsearch.aonprd.com/aon/_search';
const REQUEST_TIMEOUT_MS = 5000;
const BATCH_SIZE = 30;

const SOURCE_FIELDS = [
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

// Session-only in-memory cache (never touches localStorage; null indicates a cached miss)
export const sessionCache = {
    spells: new Map(),
    weapons: new Map(),
    armor: new Map(),
    shields: new Map(),
    equipment: new Map(),
    classes: new Map(), // "class:<name>" | "archetype:<name>" -> Map<normalizedFeatureName, level> | null
};

export function hasSessionEntry(buckets, name) {
    for (const candidate of buildSearchCandidates(name)) {
        for (const b of buckets) {
            if (sessionCache[b].has(candidate)) return true;
        }
    }
    return false;
}

export function getCachedEntry(bucket, candidate) {
    return sessionCache[bucket].get(candidate) ?? null;
}

export function createDebugCollector() {
    if (!DEBUG_AON_LOOKUP) {
        return {
            recordDocs() {},
            recordMatch() {},
            recordMiss() {},
            flush() {},
        };
    }

    const rawDocs = [];
    const matched = [];
    const unmatched = [];

    return {
        recordDocs: (docs) => rawDocs.push(...docs),
        recordMatch: (bucket, query, docName, categories, data) => {
            matched.push({
                bucket,
                query,
                matchedAs: `${docName} (${categories.join('/')})`,
                data: bucket === 'classes' ? Object.fromEntries(data) : data,
            });
        },
        recordMiss: (categories, query) => unmatched.push({ categories, query }),
        flush: () => {
            if (rawDocs.length === 0 && matched.length === 0 && unmatched.length === 0) return;
            console.groupCollapsed(
                `[PF2e Live Lookup] AoN returned ${rawDocs.length} doc(s) — ${matched.length} matched, ${unmatched.length} unmatched`
            );
            console.log('Raw AoN documents:', rawDocs);
            if (matched.length > 0) {
                console.table(
                    matched.map(({ bucket, query, matchedAs, data }) => ({
                        bucket,
                        query,
                        matchedAs,
                        data: JSON.stringify(data),
                    }))
                );
            }
            if (unmatched.length > 0) {
                console.warn('Unmatched queries (using fallbacks/heuristics):', unmatched);
            }
            console.groupEnd();
        },
    };
}

function compactAction(raw) {
    if (!raw) return '';
    let s = String(raw).toLowerCase().replace(/\s+/g, ' ').trim();

    s = s
        .replace(/\b(?:single|one|1)[\s-]+actions?\b/g, '1')
        .replace(/\btwo[\s-]+actions?\b/g, '2')
        .replace(/\bthree[\s-]+actions?\b/g, '3')
        .replace(/\bfree[\s-]+actions?\b|^free$/g, 'F')
        .replace(/\breactions?\b/g, 'R');

    s = s
        .replace(/\b1\s*,\s*2\s*,?\s*or\s*3\b/g, '1-3')
        .replace(/\b([123])\s+(?:to|-)\s+([123])\b(?!\s*(?:rd|round|min|minute|hr|hour|day)s?\b)/g, '$1-$2')
        .replace(/\b([123])\s+or\s+([123])\b(?!\s*(?:rd|round|min|minute|hr|hour|day)s?\b)/g, '$1/$2');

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

const getTraits = (doc) =>
    Array.isArray(doc.trait) ? doc.trait : (Array.isArray(doc.trait_raw) ? doc.trait_raw : []);

const DOC_TRANSFORMERS = {
    spell: (doc) => ({ bucket: 'spells', data: { a: compactAction(doc.actions) } }),
    ritual: (doc) => ({ bucket: 'spells', data: { a: compactAction(doc.actions) } }),

    weapon: (doc) => ({
        bucket: 'weapons',
        data: {
            t: getTraits(doc),
            b: parseBulk(doc.bulk),
            ...(String(doc.weapon_type || '').toLowerCase() === 'ranged' ? { r: true } : {}),
        },
    }),

    armor: (doc) => {
        const lowerTraits = getTraits(doc).map(t => String(t).toLowerCase());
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
    },

    shield: (doc) => ({
        bucket: 'shields',
        data: {
            ac: Number(doc.ac) || 2,
            h: Number(doc.hardness) || 0,
            hp: Number(doc.hp) || 0,
            b: parseBulk(doc.bulk),
        },
    }),

    equipment: (doc) => {
        const lowerTraits = getTraits(doc).map(t => String(t).toLowerCase());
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
    },

    class: (doc) => {
        const parsed = parseAoNClassFeaturesFromMarkdown(doc.markdown || doc.text || '');
        if (DEBUG_AON_LOOKUP && parsed.size === 0) {
            console.warn(`[PF2e Class Parse] 0 features extracted from class "${doc.name}". Markdown:`, doc.markdown);
        }
        return { bucket: 'classes', data: parsed };
    },

    archetype: (doc) => ({
        bucket: 'classes',
        data: parseAoNClassFeaturesFromMarkdown(doc.markdown || doc.text || ''),
    }),
};

function transformDoc(doc) {
    const fn = DOC_TRANSFORMERS[doc?.category];
    return fn ? fn(doc) : null;
}

async function queryAoNBatch(names, categories, includeMarkdown = false) {
    const shouldClauses = names.flatMap(name => [
        { match: { name: { query: name, operator: 'and' } } },
        { match: { legacy_name: { query: name, operator: 'and' } } },
    ]);

    const body = {
        size: includeMarkdown ? 20 : 200,
        _source: includeMarkdown ? [...SOURCE_FIELDS, 'markdown', 'text'] : SOURCE_FIELDS,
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

function indexBatchDocs(docs, targetBuckets) {
    const docByName = new Map();

    for (const doc of docs) {
        const transformed = transformDoc(doc);
        if (!transformed || !targetBuckets.includes(transformed.bucket)) continue;

        const entry = { transformed, docName: doc.name };
        const primary = normalizeLookupName(doc.name);
        if (primary && !docByName.get(primary)?.isPrimary) {
            docByName.set(primary, { ...entry, isPrimary: true });
        }

        const legacy = normalizeLookupName(doc.legacy_name);
        if (legacy && !docByName.has(legacy)) {
            docByName.set(legacy, { ...entry, isPrimary: false });
        }
    }

    return docByName;
}

export async function fetchMissingGroup(
    names,
    categories,
    targetBuckets,
    debug,
    includeMarkdown = false,
    cacheKeyPrefix = ''
) {
    const unique = Array.from(new Set(names.map(n => String(n || '').trim()).filter(Boolean)));
    if (unique.length === 0) return;

    for (let i = 0; i < unique.length; i += BATCH_SIZE) {
        const chunk = unique.slice(i, i + BATCH_SIZE);
        const docs = await queryAoNBatch(chunk, categories, includeMarkdown);
        debug.recordDocs(docs);

        const docByName = indexBatchDocs(docs, targetBuckets);

        for (const rawName of chunk) {
            const norm = normalizeLookupName(rawName);
            const cacheKey = `${cacheKeyPrefix}${norm}`;
            let matched = false;

            for (const candidate of buildSearchCandidates(rawName)) {
                const hit = docByName.get(candidate);
                if (!hit) continue;

                const bucketMap = sessionCache[hit.transformed.bucket];
                bucketMap.set(cacheKey, hit.transformed.data);
                if (!cacheKeyPrefix) {
                    const docNorm = normalizeLookupName(hit.docName);
                    if (docNorm && bucketMap.get(docNorm) == null) {
                        bucketMap.set(docNorm, hit.transformed.data);
                    }
                }

                debug.recordMatch(hit.transformed.bucket, rawName, hit.docName, categories, hit.transformed.data);
                matched = true;
                break;
            }

            if (!matched) {
                sessionCache[targetBuckets[0]].set(cacheKey, null);
                debug.recordMiss(categories, rawName);
            }
        }
    }
}