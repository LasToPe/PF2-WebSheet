import { RANK_LABEL, cleanNotSet, getModItemBonus } from './sheet-writer.js';

const ATTRIBUTES = [
    { key: 'str', id: 'strength' },
    { key: 'dex', id: 'dexterity' },
    { key: 'con', id: 'constitution' },
    { key: 'int', id: 'intelligence' },
    { key: 'wis', id: 'wisdom' },
    { key: 'cha', id: 'charisma' },
];

const CORE_SKILLS = [
    { id: 'acrobatics', pb: 'acrobatics', modKey: 'Acrobatics', armorPenalty: true },
    { id: 'arcana', pb: 'arcana', modKey: 'Arcana' },
    { id: 'athletics', pb: 'athletics', modKey: 'Athletics', armorPenalty: true },
    { id: 'crafting', pb: 'crafting', modKey: 'Crafting' },
    { id: 'deception', pb: 'deception', modKey: 'Deception' },
    { id: 'diplomacy', pb: 'diplomacy', modKey: 'Diplomacy' },
    { id: 'intimidation', pb: 'intimidation', modKey: 'Intimidation' },
    { id: 'medicine', pb: 'medicine', modKey: 'Medicine' },
    { id: 'nature', pb: 'nature', modKey: 'Nature' },
    { id: 'occultism', pb: 'occultism', modKey: 'Occultism' },
    { id: 'performance', pb: 'performance', modKey: 'Performance' },
    { id: 'religion', pb: 'religion', modKey: 'Religion' },
    { id: 'society', pb: 'society', modKey: 'Society' },
    { id: 'stealth', pb: 'stealth', modKey: 'Stealth', armorPenalty: true },
    { id: 'survival', pb: 'survival', modKey: 'Survival' },
    { id: 'thievery', pb: 'thievery', modKey: 'Thievery', armorPenalty: true },
];

const SIZE_MAP = { 0: 'Tiny', 1: 'Small', 2: 'Medium', 3: 'Large', 4: 'Huge' };

const ARMOR_PROF_MAP = {
    unarmored: 'unarmored',
    light: 'light-armor',
    medium: 'medium-armor',
    heavy: 'heavy-armor',
};

const RESILIENT_BONUS = {
    resilient: 1,
    greaterResilient: 2,
    majorResilient: 3,
};

export function mapAttributesAndLevel(build, { sources, fields }) {
    const level = Math.min(20, Math.max(1, Number(build.level) || 1));
    sources.level = level;

    const modsByAttr = {};
    for (const { key, id } of ATTRIBUTES) {
        const score = Number(build.abilities?.[key] ?? 10);
        const mod = Math.floor((score - 10) / 2);

        modsByAttr[key] = mod;
        sources[key] = mod;
        fields[`${id}-partial-boost`] = score >= 19 && score % 2 !== 0;
    }

    return { level, modsByAttr };
}

export function mapBioAndVitals(build, level, modsByAttr, { fields }) {
    const rawSize = build.sizeName || SIZE_MAP[build.size] || '';

    fields['character-name'] = build.name || '';
    fields.ancestry = build.ancestry || '';
    fields['heritage-traits'] = build.heritage || '';
    fields.size = rawSize ? String(rawSize).trim().charAt(0).toUpperCase() : '';
    fields.background = build.background || '';
    fields['character-class'] = build.dualClass
        ? `${build.class || ''} / ${build.dualClass}`
        : (build.class || '');

    fields.languages = Array.isArray(build.languages)
        ? build.languages.filter(l => l && !/^(none selected|not set)$/i.test(String(l).trim())).join(', ')
        : '';
    fields['resistances-immunities'] = Array.isArray(build.resistances) ? build.resistances.join(', ') : '';

    fields['bio-gender'] = cleanNotSet(build.gender);
    fields['bio-age'] = cleanNotSet(build.age);
    fields['bio-deity'] = cleanNotSet(build.deity);

    const attrBlock = build.attributes || {};
    const maxHp =
        (Number(attrBlock.ancestryhp) || 0) +
        ((Number(attrBlock.classhp) || 0) + (modsByAttr.con || 0)) * level +
        (Number(attrBlock.bonushp) || 0) +
        (Number(attrBlock.bonushpPerLevel) || 0) * level;

    fields['max-hp'] = maxHp;
    fields['current-hp-input'] = String(maxHp);
    fields.speed = (Number(attrBlock.speed) || 25) + (Number(attrBlock.speedBonus) || 0);
}

export function mapDefenses(build, lookup, modsByAttr, { sources }) {
    const profs = build.proficiencies || {};
    sources['unarmored-rank'] = Number(profs.unarmored) || 0;
    sources['light-armor-rank'] = Number(profs.light) || 0;
    sources['medium-armor-rank'] = Number(profs.medium) || 0;
    sources['heavy-armor-rank'] = Number(profs.heavy) || 0;

    const armors = Array.isArray(build.armor) ? build.armor : [];
    const wornArmor = armors.find(a => a?.worn) || armors[0] || null;
    const armorLookup = wornArmor ? lookup.findArmor(wornArmor.name) : null;

    sources['ac-armor-type'] = (wornArmor && ARMOR_PROF_MAP[wornArmor.prof]) || 'auto';

    const dexCap = armorLookup?.dc ?? null;
    sources['ac-dex-cap'] = dexCap;
    sources['ac-base'] = 10;
    sources['ac-dex'] = build.acTotal?.acAbilityBonus != null
        ? Number(build.acTotal.acAbilityBonus)
        : (dexCap != null ? Math.min(modsByAttr.dex, dexCap) : modsByAttr.dex);

    sources['ac-item'] = build.acTotal?.acItemBonus != null
        ? Number(build.acTotal.acItemBonus)
        : ((armorLookup?.ac ?? 0) + (Number(wornArmor?.pot) || 0));

    let matchedShieldData = null;
    for (const entry of Array.isArray(build.equipment) ? build.equipment : []) {
        const itemName = Array.isArray(entry) ? entry[0] : entry?.name;
        if (!itemName) continue;
        const shieldData = lookup.findShield(itemName);
        if (shieldData) {
            matchedShieldData = shieldData;
            break;
        }
    }

    const pbShieldBonus = build.acTotal?.shieldBonus != null ? Number(build.acTotal.shieldBonus) : null;
    if (matchedShieldData || (pbShieldBonus != null && pbShieldBonus > 0)) {
        sources['shield-ac'] = matchedShieldData?.ac ?? pbShieldBonus ?? 2;
        sources['shield-hardness'] = matchedShieldData?.h ?? null;
        sources['shield-max-hp'] = matchedShieldData?.hp ?? null;
        sources['shield-hp'] = matchedShieldData?.hp ?? null;
    }

    return { wornArmor, armorLookup };
}

export function mapSavesAndClassDC(build, wornArmor, { sources }) {
    const profs = build.proficiencies || {};
    const pbMods = build.mods || {};
    const resilientBonus = RESILIENT_BONUS[wornArmor?.res] || 0;

    sources['fort-rank'] = Number(profs.fortitude) || 0;
    sources['ref-rank'] = Number(profs.reflex) || 0;
    sources['will-rank'] = Number(profs.will) || 0;
    sources['fort-item'] = Math.max(resilientBonus, getModItemBonus(pbMods, 'Fortitude'));
    sources['ref-item'] = Math.max(resilientBonus, getModItemBonus(pbMods, 'Reflex'));
    sources['will-item'] = Math.max(resilientBonus, getModItemBonus(pbMods, 'Will'));

    sources['perception-rank'] = Number(profs.perception) || 0;
    sources['perception-item'] = getModItemBonus(pbMods, 'Perception');

    sources['class-dc-base'] = 10;
    sources['class-dc-key-attr'] = (build.keyability || '').toLowerCase();
    sources['class-dc-rank'] = Number(profs.classDC) || 0;
    sources['class-dc-item'] = getModItemBonus(pbMods, 'Class DC');
}

export function mapSkillsAndLores(build, modsByAttr, level, armorLookup, { sources, fields }) {
    const profs = build.proficiencies || {};
    const pbMods = build.mods || {};

    let armorCheckPenalty = 0;
    let armorIsNoisy = false;
    if (armorLookup && Number(armorLookup.cp) < 0) {
        armorIsNoisy = Boolean(armorLookup.noisy);
        if (modsByAttr.str < (Number(armorLookup.str) || 0)) {
            armorCheckPenalty = Math.abs(Number(armorLookup.cp));
        }
    }

    for (const skill of CORE_SKILLS) {
        sources[`${skill.id}-rank`] = Number(profs[skill.pb]) || 0;
        sources[`${skill.id}-item`] = getModItemBonus(pbMods, skill.modKey);
        if (skill.armorPenalty) {
            const noisyPenalty = skill.id === 'stealth' && armorIsNoisy && armorLookup?.cp
                ? Math.abs(Number(armorLookup.cp))
                : 0;
            sources[`${skill.id}-armor`] = Math.max(armorCheckPenalty, noisyPenalty);
        }
    }

    const extraLores = [];
    const lores = Array.isArray(build.lores) ? build.lores : [];
    lores.forEach(([loreName, loreRank], idx) => {
        const cleanLore = String(loreName || 'Lore').trim();
        const displayLore = /\blore$/i.test(cleanLore) ? cleanLore : `${cleanLore} Lore`;
        const rankNum = Number(loreRank) || 0;
        const itemBonus = getModItemBonus(pbMods, displayLore) || getModItemBonus(pbMods, cleanLore);

        if (idx < 2) {
            const slot = idx + 1;
            fields[`lore-${slot}-name`] = displayLore;
            sources[`lore-${slot}-rank`] = rankNum;
            sources[`lore-${slot}-item`] = itemBonus;
        } else {
            const total = modsByAttr.int + (rankNum ? rankNum + level : 0) + itemBonus;
            extraLores.push(`${displayLore}: +${total} (${RANK_LABEL[rankNum] || 'U'})`);
        }
    });

    if (extraLores.length > 0) {
        fields['skill-notes-input'] = `Additional Lores:\n${extraLores.join('\n')}`;
    }
}

export function mapNotesExtras(build, sheet) {
    if (Array.isArray(build.formula) && build.formula.length > 0) {
        const formulaLines = [];
        for (const entry of build.formula) {
            if (typeof entry === 'string') {
                formulaLines.push(`- ${entry}`);
            } else if (entry && Array.isArray(entry.known) && entry.known.length > 0) {
                formulaLines.push(`- ${entry.type || 'Known'}: ${entry.known.join(', ')}`);
            }
        }
        sheet.addNoteSection('Formulas', formulaLines);
    }

    if (Array.isArray(build.familiars) && build.familiars.length > 0) {
        const famLines = build.familiars.map(fam => {
            const abilities = Array.isArray(fam.abilities) && fam.abilities.length
                ? fam.abilities.join(', ')
                : 'None';
            return `- **${fam.name || fam.type || 'Familiar'}** (${fam.type || 'Familiar'}): ${abilities}`;
        });
        sheet.addNoteSection('Familiars', famLines);
    }

    if (Array.isArray(build.pets) && build.pets.length > 0) {
        const petLines = [];
        for (const pet of build.pets) {
            if (typeof pet === 'string') petLines.push(`- ${pet}`);
            else if (pet?.name || pet?.type) petLines.push(`- ${pet.name || pet.type} (${pet.type || 'Companion'})`);
        }
        sheet.addNoteSection('Pets / Companions', petLines);
    }
}