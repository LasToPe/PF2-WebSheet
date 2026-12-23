import { resolvePF2eEntities, normalizeLookupName } from './pf2e-lookup.js';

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

const SIZE_MAP = { 0: 'Tiny', 1: 'Small', 2: 'Medium', 3: 'Large', 4: 'Huge', 5: 'Gargantuan' };
const RANK_LABEL = { 0: 'U', 2: 'T', 4: 'E', 6: 'M', 8: 'L' };

const SENSES_REGEX = /\b(low-light vision|darkvision|greater darkvision|scent|tremorsense|echolocation|thoughtsense|lifesense)\b/i;

function cleanNotSet(val) {
    if (val == null) return '';
    const str = String(val).trim();
    return /^not set$/i.test(str) ? '' : str;
}

function getModItemBonus(mods, label) {
    if (!mods || typeof mods !== 'object') return 0;
    const target = label.toLowerCase();
    for (const [k, v] of Object.entries(mods)) {
        if (k.toLowerCase() === target && v && typeof v === 'object') {
            return Number(v['Item Bonus']) || 0;
        }
    }
    return 0;
}

function getResilientBonus(res) {
    switch (res) {
        case 'resilient': return 1;
        case 'greaterResilient': return 2;
        case 'majorResilient': return 3;
        default: return 0;
    }
}

function getStrikingDiceCount(str) {
    switch (str) {
        case 'striking': return 2;
        case 'greaterStriking': return 3;
        case 'majorStriking': return 4;
        default: return 1;
    }
}

function appendLine(fields, key, text, separator = '\n') {
    if (!text) return;
    fields[key] = fields[key] ? `${fields[key]}${separator}${text}` : text;
}

function appendClassSlot(fields, level, text) {
    appendLine(fields, `level-${level}-class-feat`, text, level === 1 ? '\n' : ', ');
}

function countDynamicRows(prefix, suffix = 'name') {
    let count = 0;
    while (document.getElementById(`${prefix}-${count + 1}-${suffix}`)) {
        count++;
    }
    return count;
}

function classifyEquipmentFallback(name, pbFlag) {
    const lower = normalizeLookupName(name);

    if (/\b(potion|elixir|scroll|talisman|mutagen|antidote|antiplague|oil|bomb|arrow|bolt|bullet|dart|ammo|ammunition|snare|feather token|fulu|catalyst|rations|torch)\b/.test(lower)) {
        return { k: 'c', b: 0.1, inv: false };
    }

    const nonInvestedGear = /\b(coin|backpack|bedroll|rope|tools|kit|lantern|mirror|crowbar|grappling|tent|waterskin|mirror|sack|pouch|instrument|spellbook|formula book|chalk|flint)\b/.test(lower);
    const likelyWorn = /\b(cloak|cape|mantle|boots|shoes|slippers|ring|amulet|necklace|pendant|belt|sash|hat|circlet|helm|crown|headband|mask|goggles|spectacles|gloves|gauntlets|bracers|armbands|anklet|brooch|wayfinder|bag of holding|spacious pouch|explorer's clothing|armor|mail|plate|leather)\b/.test(lower);

    if (likelyWorn) {
        return {
            k: 'w',
            b: /\b(bag of holding|spacious pouch)\b/.test(lower) ? 1 : 0.1,
            inv: pbFlag === 'Invested' && !nonInvestedGear,
        };
    }

    return { k: 'h', b: 0.1, inv: false };
}

function formatBulkForSheet(rawBulk, qty = 1) {
    if (rawBulk == null || rawBulk === 0 || rawBulk === '-') return null;
    const perItem = rawBulk === 'L' || rawBulk === 'l' ? 0.1 : Number(rawBulk);
    if (!Number.isFinite(perItem) || perItem <= 0) return null;
    const total = Math.round(perItem * qty * 10) / 10;
    return total > 0 ? total : null;
}

export async function convertPathbuilderToSheet(pbJson) {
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

    const spellNames = [];
    for (const sc of build.spellCasters || []) {
        for (const grp of sc?.spells || []) {
            for (const s of grp?.list || []) spellNames.push(s);
        }
    }
    if (build.focus && typeof build.focus === 'object') {
        for (const tradObj of Object.values(build.focus)) {
            for (const abObj of Object.values(tradObj || {})) {
                spellNames.push(...(abObj?.focusCantrips || []), ...(abObj?.focusSpells || []));
            }
        }
    }
    for (const r of build.rituals || []) {
        spellNames.push(typeof r === 'string' ? r : r?.name);
    }

    const lookup = await resolvePF2eEntities({
        className: build.class || '',
        dualClass: build.dualClass || '',
        spells: spellNames,
        weapons: (build.weapons || []).map(w => w?.name),
        armor: (build.armor || []).map(a => a?.name),
        equipment: (build.equipment || []).map(e => (Array.isArray(e) ? e[0] : e?.name)),
    });

    const sources = {};
    const fields = {};
    const notesSections = [];

    // ---------------------------------------------------------------------------
    // 1. Level & Attributes
    // ---------------------------------------------------------------------------
    const level = Math.min(20, Math.max(1, Number(build.level) || 1));
    sources.level = level;

    const modsByAttr = {};
    for (const { key, id } of ATTRIBUTES) {
        const score = Number(build.abilities?.[key] ?? 10);
        const mod = Math.floor((score - 10) / 2);
        const isPartial = score >= 19 && score % 2 !== 0;

        modsByAttr[key] = mod;
        sources[key] = mod;
        fields[`${id}-partial-boost`] = isPartial;
    }

    // ---------------------------------------------------------------------------
    // 2. General Information & Bio
    // ---------------------------------------------------------------------------
    fields['character-name'] = build.name || '';
    fields.ancestry = build.ancestry || '';
    fields['heritage-traits'] = build.heritage || '';
    fields.size = build.sizeName || SIZE_MAP[build.size] || '' ? String(build.sizeName || SIZE_MAP[build.size] || '').trim().charAt(0).toUpperCase() : '';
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

    // ---------------------------------------------------------------------------
    // 3. Hit Points & Speed
    // ---------------------------------------------------------------------------
    const attrBlock = build.attributes || {};
    const maxHp =
        (Number(attrBlock.ancestryhp) || 0) +
        ((Number(attrBlock.classhp) || 0) + (modsByAttr.con || 0)) * level +
        (Number(attrBlock.bonushp) || 0) +
        (Number(attrBlock.bonushpPerLevel) || 0) * level;

    fields['max-hp'] = maxHp;
    fields['current-hp-input'] = String(maxHp);

    const speed = (Number(attrBlock.speed) || 25) + (Number(attrBlock.speedBonus) || 0);
    fields.speed = speed;

    // ---------------------------------------------------------------------------
    // 4. Armor, Shield & Defenses
    // ---------------------------------------------------------------------------
    const profs = build.proficiencies || {};
    sources['unarmored-rank'] = Number(profs.unarmored) || 0;
    sources['light-armor-rank'] = Number(profs.light) || 0;
    sources['medium-armor-rank'] = Number(profs.medium) || 0;
    sources['heavy-armor-rank'] = Number(profs.heavy) || 0;

    const armors = Array.isArray(build.armor) ? build.armor : [];
    const wornArmor = armors.find(a => a?.worn) || armors[0] || null;
    const armorLookup = wornArmor ? lookup.findArmor(wornArmor.name) : null;

    const armorProfMap = {
        unarmored: 'unarmored',
        light: 'light-armor',
        medium: 'medium-armor',
        heavy: 'heavy-armor',
    };
    sources['ac-armor-type'] = (wornArmor && armorProfMap[wornArmor.prof]) || 'auto';

    const dexCap = armorLookup?.dc ?? null;
    sources['ac-dex-cap'] = dexCap;
    sources['ac-base'] = 10;
    sources['ac-dex'] = build.acTotal?.acAbilityBonus != null
        ? Number(build.acTotal.acAbilityBonus)
        : (dexCap != null ? Math.min(modsByAttr.dex, dexCap) : modsByAttr.dex);

    sources['ac-item'] = build.acTotal?.acItemBonus != null
        ? Number(build.acTotal.acItemBonus)
        : ((armorLookup?.ac ?? 0) + (Number(wornArmor?.pot) || 0));

    // Shield detection from equipment (or acTotal.shieldBonus fallback)
    const equipmentList = Array.isArray(build.equipment) ? build.equipment : [];
    let matchedShield = null;
    let matchedShieldData = null;

    for (const entry of equipmentList) {
        const itemName = Array.isArray(entry) ? entry[0] : entry?.name;
        if (!itemName) continue;
        const shieldData = lookup.findShield(itemName);
        if (shieldData) {
            matchedShield = itemName;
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

    // ---------------------------------------------------------------------------
    // 5. Saving Throws, Perception, Class DC
    // ---------------------------------------------------------------------------
    const resilientBonus = getResilientBonus(wornArmor?.res);
    const pbMods = build.mods || {};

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

    // ---------------------------------------------------------------------------
    // 6. Skills & Lores
    // ---------------------------------------------------------------------------
    let armorCheckPenalty = 0;
    let armorIsNoisy = false;
    if (armorLookup && Number(armorLookup.cp) < 0) {
        const strReq = Number(armorLookup.str) || 0;
        armorIsNoisy = Boolean(armorLookup.noisy);
        if (modsByAttr.str < strReq) {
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

    const lores = Array.isArray(build.lores) ? build.lores : [];
    const extraLores = [];
    lores.forEach(([loreName, loreRank], idx) => {
        const cleanLore = String(loreName || 'Lore').trim();
        const displayLore = /\blore$/i.test(cleanLore) ? cleanLore : `${cleanLore} Lore`;
        const rankNum = Number(loreRank) || 0;
        const itemBonus = getModItemBonus(pbMods, displayLore) || getModItemBonus(pbMods, cleanLore);

        if (idx === 0) {
            fields['lore-1-name'] = displayLore;
            sources['lore-1-rank'] = rankNum;
            sources['lore-1-item'] = itemBonus;
        } else if (idx === 1) {
            fields['lore-2-name'] = displayLore;
            sources['lore-2-rank'] = rankNum;
            sources['lore-2-item'] = itemBonus;
        } else {
            const total = modsByAttr.int + (rankNum ? rankNum + level : 0) + itemBonus;
            extraLores.push(`${displayLore}: +${total} (${RANK_LABEL[rankNum] || 'U'})`);
        }
    });

    if (extraLores.length > 0) {
        fields['skill-notes-input'] = `Additional Lores:\n${extraLores.join('\n')}`;
    }

    // ---------------------------------------------------------------------------
    // 7. Weapons & Weapon Proficiencies
    // ---------------------------------------------------------------------------
    sources['prof-unarmed-rank'] = Number(profs.unarmed) || 0;
    sources['prof-simple-rank'] = Number(profs.simple) || 0;
    sources['prof-martial-rank'] = Number(profs.martial) || 0;
    sources['prof-advanced-rank'] = Number(profs.advanced) || 0;

    const specProfs = build.specificProficiencies || {};
    const specLines = [];
    for (const tier of ['trained', 'expert', 'master', 'legendary']) {
        if (Array.isArray(specProfs[tier]) && specProfs[tier].length > 0) {
            specLines.push(`${tier[0].toUpperCase()}${tier.slice(1)}: ${specProfs[tier].join(', ')}`);
        }
    }
    fields['weapon-other-notes-input'] = specLines.join('\n');

    const highestWeaponRank = Math.max(
        sources['prof-unarmed-rank'],
        sources['prof-simple-rank'],
        sources['prof-martial-rank'],
        sources['prof-advanced-rank']
    );

    const weapons = Array.isArray(build.weapons) ? build.weapons : [];
    const strSlots = [1, 2, 3]; // weapon-1..3 use Str (or max(Str, Dex) if Finesse)
    const dexSlots = [4, 5];    // weapon-4..5 use Dex
    const overflowWeapons = [];

    for (const w of weapons) {
        const wData = lookup.findWeapon(w.name);
        const traits = Array.isArray(wData?.t) ? [...wData.t] : [];
        const hasFinesseLookup = traits.some(t => /^finesse$/i.test(t));
        const isRanged = Boolean(wData?.r);

        // Infer whether weapon uses Dex when lookup is missing
        const wProfRank = Number(profs[w.prof]) || 0;
        const wProfBonus = wProfRank === 0 ? 0 : wProfRank + level;
        const expectedStrAtk = modsByAttr.str + wProfBonus + (Number(w.pot) || 0);
        const expectedDexAtk = modsByAttr.dex + wProfBonus + (Number(w.pot) || 0);
        const inferredDex = modsByAttr.dex !== modsByAttr.str && Number(w.attack) === expectedDexAtk && Number(w.attack) !== expectedStrAtk;

        let slot = null;
        let needsFinesseTag = hasFinesseLookup;

        if (isRanged || (inferredDex && !hasFinesseLookup)) {
            slot = dexSlots.shift() ?? strSlots.shift() ?? null;
        } else {
            if (inferredDex && !hasFinesseLookup) needsFinesseTag = true;
            slot = strSlots.shift() ?? dexSlots.shift() ?? null;
        }

        const diceCount = getStrikingDiceCount(w.str);
        const dmgBonus = Number(w.damageBonus) || 0;
        const dmgBonusStr = dmgBonus > 0 ? `+${dmgBonus}` : (dmgBonus < 0 ? `${dmgBonus}` : '');
        const extraDmg = Array.isArray(w.extraDamage) && w.extraDamage.length > 0
            ? ` + ${w.extraDamage.join(' + ')}`
            : '';
        const damageText = `${diceCount}${w.die || 'd4'}${dmgBonusStr}${extraDmg}`;

        const noteParts = [...traits];
        if (needsFinesseTag && !noteParts.some(t => /^finesse$/i.test(t))) {
            noteParts.unshift('Finesse');
        }
        if (Array.isArray(w.runes) && w.runes.length > 0) {
            noteParts.push(...w.runes);
        }
        if (w.mat) noteParts.push(w.mat);
        if (wProfRank !== highestWeaponRank) {
            noteParts.push(`${w.prof || 'weapon'} prof: ${RANK_LABEL[wProfRank] || 'U'}`);
        }

        if (slot == null) {
            overflowWeapons.push(`${w.display || w.name}: +${w.attack ?? '?'} (${damageText} ${w.damageType || ''}) ${noteParts.join(', ')}`);
            continue;
        }

        fields[`weapon-${slot}-name`] = w.display || w.name || '';
        sources[`weapon-${slot}-attack-item`] = Number(w.pot) || 0;
        sources[`weapon-${slot}-notes`] = noteParts.join(', ');
        fields[`weapon-${slot}-damage`] = damageText;

        const dType = String(w.damageType || '').toUpperCase();
        fields[`weapon-${slot}-damage-type-b`] = dType === 'B';
        fields[`weapon-${slot}-damage-type-p`] = dType === 'P';
        fields[`weapon-${slot}-damage-type-s`] = dType === 'S';
    }

    if (overflowWeapons.length > 0) {
        notesSections.push(`## Additional Weapons\n${overflowWeapons.join('\n')}`);
    }

    // ---------------------------------------------------------------------------
    // 8. Feats & Specials
    // ---------------------------------------------------------------------------
    const feats = Array.isArray(build.feats) ? build.feats : [];
    const overflowFeats = [];

    for (const featEntry of feats) {
        if (!Array.isArray(featEntry)) continue;
        const [featName, extraChoice, slotType, featLevelRaw] = featEntry;
        if (!featName) continue;

        const label = extraChoice ? `${featName} (${extraChoice})` : featName;
        const featLvl = Number(featLevelRaw) || 1;
        const slotStr = String(slotType || '');

        if (featLvl === 1) {
            if (/heritage/i.test(slotStr)) {
                appendLine(fields, 'level-1-ancestry-abilities', label);
            } else if (/ancestry/i.test(slotStr)) {
                appendLine(fields, 'level-1-ancestry-feat', label);
            } else if (/background|awarded|skill/i.test(slotStr)) {
                appendLine(fields, 'level-1-background-feat', label);
            } else {
                appendClassSlot(fields, 1, label);
            }
        } else if (featLvl >= 2 && featLvl <= 20) {
            if (/skill|general|ancestry|awarded/i.test(slotStr)) {
                appendLine(fields, `level-${featLvl}-general-feat`, label);
            } else {
                appendClassSlot(fields, featLvl, label);
            }
        } else {
            overflowFeats.push(`Lv.${featLvl} [${slotStr}] ${label}`);
        }
    }

    if (overflowFeats.length > 0) {
        notesSections.push(`## Additional Feats\n${overflowFeats.join('\n')}`);
    }

    const specials = Array.isArray(build.specials) ? build.specials : [];
    const seenNormalized = new Set(
        [
            build.heritage,
            ...feats.map(f => (Array.isArray(f) ? f[0] : null)),
            ...feats.map(f => (Array.isArray(f) && f[1] ? `${f[0]} (${f[1]})` : null)),
        ]
            .filter(Boolean)
            .map(normalizeLookupName)
    );

    // Collect bare suffixes of "Prefix: Value" entries (e.g. "Domain: Moon" -> skip bare "Moon")
    const prefixedValues = new Set();
    for (const sp of specials) {
        const colonMatch = String(sp || '').match(/^[^:]+:\s*(.+)$/);
        if (colonMatch?.[1]) {
            prefixedValues.add(normalizeLookupName(colonMatch[1]));
        }
    }

    const senses = [];
    for (const rawSp of specials) {
        const sp = String(rawSp || '').trim();
        const norm = normalizeLookupName(sp);
        if (!sp || /^(not selected|none)$/i.test(sp)) continue;
        if (seenNormalized.has(norm) || prefixedValues.has(norm)) continue;

        if (SENSES_REGEX.test(sp)) {
            senses.push(sp);
            // appendLine(fields, 'level-1-ancestry-abilities', sp);
            seenNormalized.add(norm);
            continue;
        }

        // 1. Exact/stripped level from AoN Class Advancement Table
        let featureLevel = lookup.findClassFeatureLevel(sp);

        // 2. Level-1 subclass/choice patterns (e.g. "Domain: Moon", "Hunter's Edge", "Bloodline: ...")
        if (featureLevel == null) {
            featureLevel = 1;
        }

        // 3. Common PF2e progression fallbacks if AoN class lookup was offline
        if (featureLevel == null) {
            if (/\bweapon specialization\b/i.test(sp) && !/greater/i.test(sp)) featureLevel = 7;
            else if (/\bgreater weapon specialization\b/i.test(sp)) featureLevel = 15;
            else if (/\bwill expertise\b|\breflex expertise\b|\bfortitude expertise\b/i.test(sp)) featureLevel = 3;
            else if (/\bperception mastery\b|\bweapon expertise\b/i.test(sp)) featureLevel = 5;
            else if (/\bjuggernaut\b|\bevasion\b|\bresolve\b/i.test(sp)) featureLevel = 7;
        }

        if (featureLevel != null && featureLevel >= 1 && featureLevel <= 20) {
            appendClassSlot(fields, featureLevel, sp);
        } else {
            appendClassSlot(fields, 1, sp);
        }

        seenNormalized.add(norm);
    }

    if (senses.length > 0) {
        fields['perception-notes-input'] = senses.join(', ');
    }

    // ---------------------------------------------------------------------------
    // 9. Wealth & Inventory
    // ---------------------------------------------------------------------------
    const money = build.money || {};
    fields['coin-cp'] = money.cp ?? 0;
    fields['coin-sp'] = money.sp ?? 0;
    fields['coin-gp'] = money.gp ?? 0;
    fields['coin-pp'] = money.pp ?? 0;

    const heldItems = [];
    const consumableItems = [];
    const wornItems = [];

    for (const entry of equipmentList) {
        const rawName = Array.isArray(entry) ? entry[0] : entry?.name;
        const qty = Array.isArray(entry) ? (Number(entry[1]) || 1) : (Number(entry?.qty) || 1);
        const pbFlag = Array.isArray(entry) && entry.slice(2).includes('Invested') ? 'Invested' : null;
        if (!rawName) continue;

        const displayName = qty > 1 ? `${rawName} (x${qty})` : rawName;

        const shieldMatch = lookup.findShield(rawName);
        const eqLookup = lookup.findEquipment(rawName);
        const armorMatch = !eqLookup && !shieldMatch ? lookup.findArmor(rawName) : null;

        if (shieldMatch) {
            heldItems.push({ desc: displayName, bulk: formatBulkForSheet(shieldMatch.b, qty) });
        } else if (armorMatch) {
            wornItems.push({ desc: displayName, bulk: formatBulkForSheet(armorMatch.b, qty), invested: false });
        } else {
            const resolved = eqLookup || classifyEquipmentFallback(rawName, pbFlag);
            const bulk = formatBulkForSheet(resolved.b, qty);

            if (resolved.k === 'c') {
                consumableItems.push({ desc: displayName, bulk });
            } else if (resolved.k === 'w') {
                const isInvested = Boolean(resolved.inv) || (eqLookup == null && pbFlag === 'Invested');
                wornItems.push({ desc: displayName, bulk, invested: isInvested });
            } else {
                heldItems.push({ desc: displayName, bulk });
            }
        }
    }

    // Ensure worn armor from build.armor is represented in Worn Items if not already listed
    if (wornArmor && !wornItems.some(i => normalizeLookupName(i.desc).includes(normalizeLookupName(wornArmor.name)))) {
        wornItems.unshift({
            desc: wornArmor.display || wornArmor.name,
            bulk: formatBulkForSheet(armorLookup?.b, 1),
            invested: false,
        });
    }

    const overflowInventory = [];
    const fillInventoryBucket = (items, prefix, maxRows, hasInvested = false) => {
        let investedCount = 0;
        items.forEach((item, idx) => {
            if (idx < maxRows) {
                const rowNum = idx + 1;
                fields[`inventory-${prefix}-${rowNum}-description`] = item.desc;
                sources[`inventory-${prefix}-${rowNum}-bulk`] = item.bulk;
                if (hasInvested) {
                    const allowInvest = item.invested && investedCount < 10;
                    if (allowInvest) investedCount++;
                    fields[`inventory-${prefix}-${rowNum}-invested`] = allowInvest;
                }
            } else {
                overflowInventory.push(`[${prefix}] ${item.desc}`);
            }
        });
    };

    fillInventoryBucket(heldItems, 'held', 15, false);
    fillInventoryBucket(consumableItems, 'consumable', 10, false);
    fillInventoryBucket(wornItems, 'worn', 15, true);

    if (overflowInventory.length > 0) {
        notesSections.push(`## Overflow Inventory\n${overflowInventory.join('\n')}`);
    }

    // ---------------------------------------------------------------------------
    // 10. Spells, Focus Spells, Innate Spells, Rituals
    // ---------------------------------------------------------------------------
    const casters = Array.isArray(build.spellCasters) ? build.spellCasters : [];
    const regularCasters = casters.filter(c => !c?.innate);
    const innateCasters = casters.filter(c => Boolean(c?.innate));

    const cantripRowsMax = countDynamicRows('cantrip', 'name') || 25;
    const col1Max = countDynamicRows('spell-col1', 'name') || 27;
    const col2Max = countDynamicRows('spell-col2', 'name') || 27;

    const cantripsQueue = [];
    const overflowSpells = [];

    if (regularCasters.length > 0) {
        // Prefer highest-proficiency regular caster as the sheet's primary caster
        const primary = [...regularCasters].sort((a, b) => (b.proficiency || 0) - (a.proficiency || 0))[0];

        const trad = String(primary.magicTradition || '').toLowerCase();
        if (['arcane', 'occult', 'primal', 'divine'].includes(trad)) {
            fields[`tradition-${trad}`] = true;
        }

        const cType = String(primary.spellcastingType || '').toLowerCase();
        if (cType === 'prepared' || cType === 'spontaneous') {
            fields[`caster-type-${cType}`] = true;
        }

        sources['spell-key-attr'] = String(primary.ability || '').toLowerCase();
        sources['spell-attack-rank'] = Number(primary.proficiency) || 0;
        sources['spell-dc-rank'] = Number(primary.proficiency) || 0;

        const perDay = Array.isArray(primary.perDay) ? primary.perDay : [];
        if (perDay[0] != null) fields['cantrips-per-day'] = perDay[0];
        for (let r = 1; r <= 10; r++) {
            if (perDay[r] > 0) {
                fields[`spell-slot-day-${r}`] = perDay[r];
                fields[`spell-slot-rem-${r}`] = perDay[r];
            }
        }

        // Build prepared counts map: `${level}:${normName}` -> count
        const prepCounts = new Map();
        if (Array.isArray(primary.prepared)) {
            for (const group of primary.prepared) {
                const sLvl = Number(group.spellLevel) || 0;
                for (const sName of group.list || []) {
                    const key = `${sLvl}:${normalizeLookupName(sName)}`;
                    prepCounts.set(key, (prepCounts.get(key) || 0) + 1);
                }
            }
        }

        const mainSpellsQueue = [];
        for (const group of primary.spells || []) {
            const sLvl = Number(group.spellLevel) || 0;
            for (const sName of group.list || []) {
                const sData = lookup.findSpell(sName);
                const actions = sData?.a || '';
                const prepKey = `${sLvl}:${normalizeLookupName(sName)}`;
                const prepCount = prepCounts.get(prepKey) || 0;

                if (sLvl === 0) {
                    cantripsQueue.push({ name: sName, actions, prep: prepCount > 0 });
                } else {
                    mainSpellsQueue.push({
                        name: sName,
                        actions,
                        rank: String(sLvl),
                        prep: cType === 'prepared' && prepCount > 0 ? prepCount : '',
                    });
                }
            }
        }

        mainSpellsQueue.forEach((sp, idx) => {
            if (idx < col1Max) {
                const n = idx + 1;
                fields[`spell-col1-${n}-name`] = sp.name;
                fields[`spell-col1-${n}-actions`] = sp.actions;
                fields[`spell-col1-${n}-rank`] = sp.rank;
                fields[`spell-col1-${n}-prep`] = sp.prep;
            } else if (idx < col1Max + col2Max) {
                const n = idx - col1Max + 1;
                fields[`spell-col2-${n}-name`] = sp.name;
                fields[`spell-col2-${n}-actions`] = sp.actions;
                fields[`spell-col2-${n}-rank`] = sp.rank;
                fields[`spell-col2-${n}-prep`] = sp.prep;
            } else {
                overflowSpells.push(`Rank ${sp.rank}: ${sp.name}`);
            }
        });

        // Document secondary casters (e.g. archetype spellcasting) in Full Page Notes
        const secondaryCasters = regularCasters.filter(c => c !== primary);
        for (const sec of secondaryCasters) {
            const lines = [`### ${sec.name || 'Secondary Caster'} (${sec.magicTradition || ''}, ${sec.spellcastingType || ''}, Key: ${(sec.ability || '').toUpperCase()}, ${RANK_LABEL[sec.proficiency] || 'U'})`];
            for (const grp of sec.spells || []) {
                if (grp.list?.length) {
                    lines.push(`- Rank ${grp.spellLevel}: ${grp.list.join(', ')}`);
                }
            }
            notesSections.push(lines.join('\n'));
        }
    }

    // Focus Points & Focus Spells
    const focusPoints = Math.min(3, Math.max(0, Number(build.focusPoints) || 0));
    for (let i = 1; i <= 3; i++) {
        fields[`focus-pt-${i}`] = i <= focusPoints;
    }

    const focusSpells = [];
    if (build.focus && typeof build.focus === 'object') {
        for (const tradObj of Object.values(build.focus)) {
            if (!tradObj || typeof tradObj !== 'object') continue;
            for (const abObj of Object.values(tradObj)) {
                if (!abObj || typeof abObj !== 'object') continue;
                for (const fc of abObj.focusCantrips || []) {
                    const sData = lookup.findSpell(fc);
                    cantripsQueue.push({ name: `${fc} (Focus)`, actions: sData?.a || '', prep: true });
                }
                for (const fs of abObj.focusSpells || []) {
                    const sData = lookup.findSpell(fs);
                    focusSpells.push({ name: fs, actions: sData?.a || '' });
                }
            }
        }
    }

    focusSpells.forEach((fs, idx) => {
        if (idx < 15) {
            const n = idx + 1;
            fields[`focus-${n}-name`] = fs.name;
            fields[`focus-${n}-actions`] = fs.actions;
        } else {
            overflowSpells.push(`Focus: ${fs.name}`);
        }
    });

    // Fill Cantrips table
    cantripsQueue.forEach((c, idx) => {
        if (idx < cantripRowsMax) {
            const n = idx + 1;
            fields[`cantrip-${n}-name`] = c.name;
            fields[`cantrip-${n}-actions`] = c.actions;
            fields[`cantrip-${n}-prep`] = Boolean(c.prep);
        } else {
            overflowSpells.push(`Cantrip: ${c.name}`);
        }
    });

    // Innate Spells
    const innateRows = [];
    for (const ic of innateCasters) {
        const perDay = Array.isArray(ic.perDay) ? ic.perDay : [];
        for (const grp of ic.spells || []) {
            const sLvl = Number(grp.spellLevel) || 0;
            const freqCount = perDay[sLvl];
            const freq = sLvl === 0 && !freqCount ? 'At Will' : (freqCount ? `${freqCount}/day` : '1/day');
            for (const sName of grp.list || []) {
                const sData = lookup.findSpell(sName);
                innateRows.push({ name: sName, actions: sData?.a || '', freq });
            }
        }
    }

    innateRows.forEach((inn, idx) => {
        if (idx < 8) {
            const n = idx + 1;
            fields[`innate-${n}-name`] = inn.name;
            fields[`innate-${n}-actions`] = inn.actions;
            fields[`innate-${n}-freq`] = inn.freq;
        } else {
            overflowSpells.push(`Innate (${inn.freq}): ${inn.name}`);
        }
    });

    // Rituals
    const rituals = Array.isArray(build.rituals) ? build.rituals : [];
    rituals.forEach((r, idx) => {
        const rName = typeof r === 'string' ? r : (r?.name || '');
        const rRank = typeof r === 'object' && r?.level != null ? String(r.level) : '';
        const rCost = typeof r === 'object' && r?.cost != null ? String(r.cost) : '';
        if (!rName) return;

        if (idx < 5) {
            fields[`ritual-col1-${idx + 1}-name`] = rName;
            fields[`ritual-col1-${idx + 1}-rank`] = rRank;
            fields[`ritual-col1-${idx + 1}-cost`] = rCost;
        } else if (idx < 10) {
            fields[`ritual-col2-${idx - 4}-name`] = rName;
            fields[`ritual-col2-${idx - 4}-rank`] = rRank;
            fields[`ritual-col2-${idx - 4}-cost`] = rCost;
        } else {
            overflowSpells.push(`Ritual: ${rName}`);
        }
    });

    if (overflowSpells.length > 0) {
        notesSections.push(`## Overflow Spells\n${overflowSpells.join('\n')}`);
    }

    // ---------------------------------------------------------------------------
    // 11. Formulas, Familiars, Pets -> Page 5 Notes
    // ---------------------------------------------------------------------------
    if (Array.isArray(build.formula) && build.formula.length > 0) {
        const formulaLines = ['## Formulas'];
        for (const entry of build.formula) {
            if (typeof entry === 'string') {
                formulaLines.push(`- ${entry}`);
            } else if (entry && Array.isArray(entry.known) && entry.known.length > 0) {
                formulaLines.push(`- ${entry.type || 'Known'}: ${entry.known.join(', ')}`);
            }
        }
        if (formulaLines.length > 1) notesSections.push(formulaLines.join('\n'));
    }

    if (Array.isArray(build.familiars) && build.familiars.length > 0) {
        const famLines = ['## Familiars'];
        for (const fam of build.familiars) {
            const abilities = Array.isArray(fam.abilities) && fam.abilities.length
                ? fam.abilities.join(', ')
                : 'None';
            famLines.push(`- **${fam.name || fam.type || 'Familiar'}** (${fam.type || 'Familiar'}): ${abilities}`);
        }
        notesSections.push(famLines.join('\n'));
    }

    if (Array.isArray(build.pets) && build.pets.length > 0) {
        const petLines = ['## Pets / Companions'];
        for (const pet of build.pets) {
            if (typeof pet === 'string') petLines.push(`- ${pet}`);
            else if (pet?.name || pet?.type) petLines.push(`- ${pet.name || pet.type} (${pet.type || 'Companion'})`);
        }
        if (petLines.length > 1) notesSections.push(petLines.join('\n'));
    }

    if (notesSections.length > 0) {
        fields['notes-page-enabled'] = true;
        fields['full-page-notes'] = notesSections.join('\n\n');
    }

    return { sources, fields };
}