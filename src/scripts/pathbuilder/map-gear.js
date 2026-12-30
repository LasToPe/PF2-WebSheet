import { normalizeLookupName } from '../pf2e-lookup.js';
import { LIMITS, RANK_LABEL } from './sheet-writer.js';

const STRIKING_DICE = {
    striking: 2,
    greaterStriking: 3,
    majorStriking: 4,
};

function classifyEquipmentFallback(name, pbFlag) {
    const lower = normalizeLookupName(name);

    if (/\b(potion|elixir|scroll|talisman|mutagen|antidote|antiplague|oil|bomb|arrow|bolt|bullet|dart|ammo|ammunition|snare|feather token|fulu|catalyst|rations|torch)\b/.test(lower)) {
        return { k: 'c', b: 0.1, inv: false };
    }

    const nonInvestedGear = /\b(coin|backpack|bedroll|rope|tools|kit|lantern|mirror|crowbar|grappling|tent|waterskin|sack|pouch|instrument|spellbook|formula book|chalk|flint)\b/.test(lower);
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

export function mapWeapons(build, lookup, modsByAttr, level, sheet) {
    const { sources, fields } = sheet;
    const profs = build.proficiencies || {};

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

    const strSlots = [1, 2, 3];
    const dexSlots = [4, 5];
    const overflowWeapons = [];

    for (const w of Array.isArray(build.weapons) ? build.weapons : []) {
        const wData = lookup.findWeapon(w.name);
        const traits = Array.isArray(wData?.t) ? [...wData.t] : [];
        const hasFinesseLookup = traits.some(t => /^finesse$/i.test(t));
        const isRanged = Boolean(wData?.r);

        const wProfRank = Number(profs[w.prof]) || 0;
        const wProfBonus = wProfRank === 0 ? 0 : wProfRank + level;
        const expectedStrAtk = modsByAttr.str + wProfBonus + (Number(w.pot) || 0);
        const expectedDexAtk = modsByAttr.dex + wProfBonus + (Number(w.pot) || 0);
        const inferredDex =
            modsByAttr.dex !== modsByAttr.str &&
            Number(w.attack) === expectedDexAtk &&
            Number(w.attack) !== expectedStrAtk;

        const useRanged = isRanged || (inferredDex && !hasFinesseLookup);
        const slot = useRanged
            ? (dexSlots.shift() ?? strSlots.shift() ?? null)
            : (strSlots.shift() ?? dexSlots.shift() ?? null);

        const diceCount = STRIKING_DICE[w.str] || 1;
        const dmgBonus = Number(w.damageBonus) || 0;
        const dmgBonusStr = dmgBonus > 0 ? `+${dmgBonus}` : (dmgBonus < 0 ? `${dmgBonus}` : '');
        const extraDmg = Array.isArray(w.extraDamage) && w.extraDamage.length > 0
            ? ` + ${w.extraDamage.join(' + ')}`
            : '';
        const damageText = `${diceCount}${w.die || 'd4'}${dmgBonusStr}${extraDmg}`;

        const validProfCats = new Set(['unarmed', 'simple', 'martial', 'advanced', 'other']);
        const profCat = validProfCats.has(w.prof) ? w.prof : 'auto';

        const noteParts = [...traits];
        if (Array.isArray(w.runes) && w.runes.length > 0) noteParts.push(...w.runes);
        if (w.mat) noteParts.push(w.mat);
        if (profCat === 'auto' && wProfRank !== highestWeaponRank) {
            noteParts.push(`${w.prof || 'weapon'} prof: ${RANK_LABEL[wProfRank] || 'U'}`);
        }

        const dType = String(w.damageType || '').trim().toUpperCase();
        const formattedDamage = dType ? `${damageText} (${dType})` : damageText;

        if (slot == null) {
            overflowWeapons.push(`${w.display || w.name}: +${w.attack ?? '?'} (${formattedDamage}) ${noteParts.join(', ')}`);
            continue;
        }

        fields[`weapon-${slot}-name`] = w.display || w.name || '';
        sources[`weapon-${slot}-type`] = useRanged ? 'ranged' : 'melee';
        sources[`weapon-${slot}-attr-select`] = useRanged ? 'dex' : 'str';
        sources[`weapon-${slot}-prof-cat`] = profCat;
        sources[`weapon-${slot}-attack-item`] = Number(w.pot) || 0;
        sources[`weapon-${slot}-notes`] = noteParts.join(', ');
        fields[`weapon-${slot}-damage`] = formattedDamage;
    }

    sheet.addNoteSection('Additional Weapons', overflowWeapons);
}

export function mapInventory(build, lookup, wornArmor, armorLookup, sheet) {
    const { fields, sources } = sheet;
    const money = build.money || {};
    fields['coin-cp'] = money.cp ?? 0;
    fields['coin-sp'] = money.sp ?? 0;
    fields['coin-gp'] = money.gp ?? 0;
    fields['coin-pp'] = money.pp ?? 0;

    const heldItems = [];
    const consumableItems = [];
    const wornItems = [];

    for (const entry of Array.isArray(build.equipment) ? build.equipment : []) {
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
                const invested = Boolean(resolved.inv) || (eqLookup == null && pbFlag === 'Invested');
                wornItems.push({ desc: displayName, bulk, invested });
            } else {
                heldItems.push({ desc: displayName, bulk });
            }
        }
    }

    if (wornArmor && !wornItems.some(i => normalizeLookupName(i.desc).includes(normalizeLookupName(wornArmor.name)))) {
        wornItems.unshift({
            desc: wornArmor.display || wornArmor.name,
            bulk: formatBulkForSheet(armorLookup?.b, 1),
            invested: false,
        });
    }

    const overflowInventory = [];
    const overflowInvested = [];
    const fillBucket = (items, prefix, maxRows, hasInvested = false) => {
        let investedCount = 0;
        sheet.fillColumns(
            [{ prefix: `inventory-${prefix}`, max: maxRows }],
            items,
            (rowKey, item) => {
                fields[`${rowKey}-description`] = item.desc;
                sources[`${rowKey}-bulk`] = item.bulk;
                if (hasInvested) {
                    if (item.invested) {
                        if (investedCount < LIMITS.MAX_INVESTED) {
                            investedCount++;
                            fields[`${rowKey}-invested`] = true;
                        } else {
                            fields[`${rowKey}-invested`] = false;
                            overflowInvested.push(item.desc);
                        }
                    } else {
                        fields[`${rowKey}-invested`] = false;
                    }
                }
            },
            (item) => overflowInventory.push(`[${prefix}] ${item.desc}`)
        );
    };

    fillBucket(heldItems, 'held', LIMITS.HELD, false);
    fillBucket(consumableItems, 'consumable', LIMITS.CONSUMABLE, false);
    fillBucket(wornItems, 'worn', LIMITS.WORN, true);

    if (overflowInvested.length > 0) {
        sheet.addWarning(
            `More than ${LIMITS.MAX_INVESTED} invested items found. The following items were imported without the Invested checkbox checked: ${overflowInvested.join(', ')}.`
        );
        sheet.addNoteSection(
            'Invested Limit Reached',
            overflowInvested.map(desc => `- ${desc} (exceeded ${LIMITS.MAX_INVESTED}-item invested limit)`)
        );
    }

    sheet.addNoteSection('Overflow Inventory', overflowInventory);
}