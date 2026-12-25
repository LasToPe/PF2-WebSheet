import { buildSearchCandidates } from './normalize.js';

export const FALLBACK_ARMOR = {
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

export const FALLBACK_SHIELDS = {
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

export const FALLBACK_WEAPONS = {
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

export function findInFallbacks(fallbackMaps, name) {
    if (!fallbackMaps?.length) return null;
    for (const candidate of buildSearchCandidates(name)) {
        for (const map of fallbackMaps) {
            if (map[candidate]) return map[candidate];
        }
    }
    return null;
}