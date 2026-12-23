import { normalizeLookupName } from '../pf2e-lookup.js';

const SENSES_REGEX = /\b(low-light vision|darkvision|greater darkvision|scent|tremorsense|echolocation|thoughtsense|lifesense)\b/i;

export function mapFeatsAndSpecials(build, lookup, sheet) {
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
                sheet.appendField('level-1-ancestry-abilities', label);
            } else if (/ancestry/i.test(slotStr)) {
                sheet.appendField('level-1-ancestry-feat', label);
            } else if (/background|awarded|skill/i.test(slotStr)) {
                sheet.appendField('level-1-background-feat', label);
            } else {
                sheet.appendClassSlot(1, label);
            }
        } else if (featLvl >= 2 && featLvl <= 20) {
            if (/skill|general|ancestry|awarded/i.test(slotStr)) {
                sheet.appendField(`level-${featLvl}-general-feat`, label);
            } else {
                sheet.appendClassSlot(featLvl, label);
            }
        } else {
            overflowFeats.push(`Lv.${featLvl} [${slotStr}] ${label}`);
        }
    }

    sheet.addNoteSection('Additional Feats', overflowFeats);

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

    const prefixedValues = new Set();
    for (const sp of specials) {
        const colonMatch = String(sp || '').match(/^[^:]+:\s*(.+)$/);
        if (colonMatch?.[1]) prefixedValues.add(normalizeLookupName(colonMatch[1]));
    }

    const senses = [];
    for (const rawSp of specials) {
        const sp = String(rawSp || '').trim();
        const norm = normalizeLookupName(sp);
        if (!sp || /^(not selected|none)$/i.test(sp)) continue;
        if (seenNormalized.has(norm) || prefixedValues.has(norm)) continue;

        if (SENSES_REGEX.test(sp)) {
            senses.push(sp);
            seenNormalized.add(norm);
            continue;
        }

        const featureLevel = lookup.findClassFeatureLevel(sp);
        const targetLevel = featureLevel != null && featureLevel >= 1 && featureLevel <= 20
            ? featureLevel
            : 1;
        sheet.appendClassSlot(targetLevel, sp);
        seenNormalized.add(norm);
    }

    if (senses.length > 0) {
        sheet.fields['perception-notes-input'] = senses.join(', ');
    }
}