import { normalizeLookupName, buildSearchCandidates } from './lookup/normalize.js';
import {
    FALLBACK_ARMOR,
    FALLBACK_SHIELDS,
    FALLBACK_WEAPONS,
    findInFallbacks,
} from './lookup/fallbacks.js';
import { parseClassNames } from './lookup/aon-class-parser.js';
import {
    DEBUG_AON_LOOKUP,
    sessionCache,
    hasSessionEntry,
    getCachedEntry,
    createDebugCollector,
    fetchMissingGroup,
} from './lookup/aon-client.js';

export { normalizeLookupName };

const ITEM_GROUPS = {
    spells: {
        categories: ['spell', 'ritual'],
        buckets: ['spells'],
        fallbacks: [],
    },
    weapons: {
        categories: ['weapon'],
        buckets: ['weapons'],
        fallbacks: [FALLBACK_WEAPONS],
    },
    armor: {
        categories: ['armor', 'shield'],
        buckets: ['armor', 'shields'],
        fallbacks: [FALLBACK_ARMOR],
    },
    equipment: {
        categories: ['equipment', 'shield', 'armor'],
        buckets: ['equipment', 'shields', 'armor'],
        fallbacks: [FALLBACK_SHIELDS, FALLBACK_ARMOR],
    },
};

function mergeClassFeatureLevels(classCacheKeys) {
    const activeFeatures = new Map();
    for (const { cacheKey } of classCacheKeys) {
        const entry = sessionCache.classes.get(cacheKey);
        if (!(entry instanceof Map)) continue;
        for (const [featKey, lvl] of entry.entries()) {
            if (!activeFeatures.has(featKey)) {
                activeFeatures.set(featKey, lvl);
            }
        }
    }
    return activeFeatures;
}

function findEntry(bucket, fallbackMap, name) {
    for (const candidate of buildSearchCandidates(name)) {
        const cached = getCachedEntry(bucket, candidate);
        if (cached) return cached;
        if (fallbackMap?.[candidate]) return fallbackMap[candidate];
    }
    return null;
}

export async function resolvePF2eEntities({
    className = '',
    dualClass = '',
    spells = [],
    weapons = [],
    armor = [],
    equipment = [],
} = {}) {
    const { classes: baseClasses, archetypes: subArchetypes } = parseClassNames(className, dualClass);
    const classCacheKeys = [
        ...baseClasses.map(n => ({ name: n, cacheKey: `class:${normalizeLookupName(n)}` })),
        ...subArchetypes.map(n => ({ name: n, cacheKey: `archetype:${normalizeLookupName(n)}` })),
    ];

    const debug = createDebugCollector();
    const tasks = [];

    const missingBaseClasses = baseClasses.filter(n => !sessionCache.classes.has(`class:${normalizeLookupName(n)}`));
    const missingArchetypes = subArchetypes.filter(n => !sessionCache.classes.has(`archetype:${normalizeLookupName(n)}`));
    if (missingBaseClasses.length) {
        tasks.push(fetchMissingGroup(missingBaseClasses, ['class'], ['classes'], debug, true, 'class:'));
    }
    if (missingArchetypes.length) {
        tasks.push(fetchMissingGroup(missingArchetypes, ['archetype'], ['classes'], debug, true, 'archetype:'));
    }

    const inputsByGroup = { spells, weapons, armor, equipment };
    for (const [groupKey, { categories, buckets, fallbacks }] of Object.entries(ITEM_GROUPS)) {
        const missing = inputsByGroup[groupKey].filter(
            n => !findInFallbacks(fallbacks, n) && !hasSessionEntry(buckets, n)
        );
        if (missing.length) {
            tasks.push(fetchMissingGroup(missing, categories, buckets, debug));
        }
    }

    if (tasks.length > 0) {
        try {
            await Promise.all(tasks);
            debug.flush();
        } catch (err) {
            console.warn('[PF2e Live Lookup] Live AoN lookup unavailable; continuing with fallback rules:', err.message);
        }
    }

    const activeClassFeatureLevels = mergeClassFeatureLevels(classCacheKeys);
    if (DEBUG_AON_LOOKUP && classCacheKeys.length > 0) {
        console.log(
            `[PF2e Class Features Map] (${classCacheKeys.map(k => k.name).join(', ')}) -> ${activeClassFeatureLevels.size} feature(s):`,
            Object.fromEntries(activeClassFeatureLevels)
        );
    }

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