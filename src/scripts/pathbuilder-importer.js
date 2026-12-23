import { resolvePF2eEntities } from './pf2e-lookup.js';
import { createSheetWriter } from './pathbuilder/sheet-writer.js';
import {
    mapAttributesAndLevel,
    mapBioAndVitals,
    mapDefenses,
    mapSavesAndClassDC,
    mapSkillsAndLores,
    mapNotesExtras,
} from './pathbuilder/map-core.js';
import {
    mapWeapons,
    mapInventory,
} from './pathbuilder/map-gear.js';
import { mapFeatsAndSpecials } from './pathbuilder/map-feats-and-specials.js';
import {
    mapSpellcasting,
} from './pathbuilder/map-spells.js';

function validatePathbuilderJson(pbJson) {
    if (!pbJson || typeof pbJson !== 'object') {
        throw new Error('Invalid JSON file: expected an object.');
    }
    if ('sources' in pbJson || 'fields' in pbJson) {
        throw new Error('This looks like a native character sheet JSON. Please use "Import JSON" instead.');
    }
    if (pbJson.success === false) {
        throw new Error('Pathbuilder export reported success=false.');
    }

    const build = pbJson.build;
    if (!build || typeof build !== 'object') {
        throw new Error('Invalid Pathbuilder JSON: missing "build" object.');
    }
    return build;
}

function collectSpellNames(build) {
    const names = [];

    for (const sc of build.spellCasters || []) {
        for (const grp of sc?.spells || []) {
            for (const s of grp?.list || []) names.push(s);
        }
    }

    if (build.focus && typeof build.focus === 'object') {
        for (const tradObj of Object.values(build.focus)) {
            for (const abObj of Object.values(tradObj || {})) {
                names.push(...(abObj?.focusCantrips || []), ...(abObj?.focusSpells || []));
            }
        }
    }

    for (const r of build.rituals || []) {
        names.push(typeof r === 'string' ? r : r?.name);
    }

    return names;
}

function prefetchPathbuilderEntities(build) {
    return resolvePF2eEntities({
        className: build.class || '',
        dualClass: build.dualClass || '',
        spells: collectSpellNames(build),
        weapons: (build.weapons || []).map(w => w?.name),
        armor: (build.armor || []).map(a => a?.name),
        equipment: (build.equipment || []).map(e => (Array.isArray(e) ? e[0] : e?.name)),
    });
}

export async function convertPathbuilderToSheet(pbJson) {
    const build = validatePathbuilderJson(pbJson);
    const lookup = await prefetchPathbuilderEntities(build);
    const sheet = createSheetWriter();

    const { level, modsByAttr } = mapAttributesAndLevel(build, sheet);
    mapBioAndVitals(build, level, modsByAttr, sheet);

    const { wornArmor, armorLookup } = mapDefenses(build, lookup, modsByAttr, sheet);
    mapSavesAndClassDC(build, wornArmor, sheet);
    mapSkillsAndLores(build, modsByAttr, level, armorLookup, sheet);

    mapWeapons(build, lookup, modsByAttr, level, sheet);
    mapFeatsAndSpecials(build, lookup, sheet);
    mapInventory(build, lookup, wornArmor, armorLookup, sheet);

    mapSpellcasting(build, lookup, sheet);
    mapNotesExtras(build, sheet);

    return sheet.result();
}
