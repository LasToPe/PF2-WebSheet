import { normalizeLookupName } from '../pf2e-lookup.js';
import { LIMITS, RANK_LABEL, countDynamicRows } from './sheet-writer.js';

function mapPrimaryCaster(primary, lookup, sheet, cantripsQueue, overflowSpells) {
    const { fields, sources } = sheet;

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

    const prepCounts = new Map();
    for (const group of Array.isArray(primary.prepared) ? primary.prepared : []) {
        const sLvl = Number(group.spellLevel) || 0;
        for (const sName of group.list || []) {
            const key = `${sLvl}:${normalizeLookupName(sName)}`;
            prepCounts.set(key, (prepCounts.get(key) || 0) + 1);
        }
    }

    const mainSpellsQueue = [];
    for (const group of primary.spells || []) {
        const sLvl = Number(group.spellLevel) || 0;
        for (const sName of group.list || []) {
            const actions = lookup.findSpell(sName)?.a || '';
            const prepCount = prepCounts.get(`${sLvl}:${normalizeLookupName(sName)}`) || 0;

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

    const col1Max = countDynamicRows('spell-col1', 'name') || LIMITS.DEFAULT_SPELL_COL;
    const col2Max = countDynamicRows('spell-col2', 'name') || LIMITS.DEFAULT_SPELL_COL;

    sheet.fillColumns(
        [{ prefix: 'spell-col1', max: col1Max }, { prefix: 'spell-col2', max: col2Max }],
        mainSpellsQueue,
        (rowKey, sp) => {
            fields[`${rowKey}-name`] = sp.name;
            fields[`${rowKey}-actions`] = sp.actions;
            fields[`${rowKey}-rank`] = sp.rank;
            fields[`${rowKey}-prep`] = sp.prep;
        },
        (sp) => overflowSpells.push(`Rank ${sp.rank}: ${sp.name}`)
    );
}

function mapSecondaryCasters(casters, primary, sheet) {
    for (const sec of casters) {
        if (sec === primary) continue;
        const lines = [
            `### ${sec.name || 'Secondary Caster'} (${sec.magicTradition || ''}, ${sec.spellcastingType || ''}, Key: ${(sec.ability || '').toUpperCase()}, ${RANK_LABEL[sec.proficiency] || 'U'})`,
        ];
        for (const grp of sec.spells || []) {
            if (grp.list?.length) {
                lines.push(`- Rank ${grp.spellLevel}: ${grp.list.join(', ')}`);
            }
        }
        sheet.addNoteBlock(lines.join('\n'));
    }
}

export function mapSpellcasting(build, lookup, sheet) {
    const { fields } = sheet;
    const casters = Array.isArray(build.spellCasters) ? build.spellCasters : [];
    const regularCasters = casters.filter(c => !c?.innate);
    const innateCasters = casters.filter(c => Boolean(c?.innate));

    const cantripsQueue = [];
    const overflowSpells = [];

    if (regularCasters.length > 0) {
        const primary = [...regularCasters].sort((a, b) => (b.proficiency || 0) - (a.proficiency || 0))[0];
        mapPrimaryCaster(primary, lookup, sheet, cantripsQueue, overflowSpells);
        mapSecondaryCasters(regularCasters, primary, sheet);
    }

    // Focus Points & Focus Spells
    const focusPoints = Math.min(LIMITS.MAX_FOCUS_POINTS, Math.max(0, Number(build.focusPoints) || 0));
    for (let i = 1; i <= LIMITS.MAX_FOCUS_POINTS; i++) {
        fields[`focus-pt-${i}`] = i <= focusPoints;
    }

    const focusSpells = [];
    if (build.focus && typeof build.focus === 'object') {
        for (const tradObj of Object.values(build.focus)) {
            if (!tradObj || typeof tradObj !== 'object') continue;
            for (const abObj of Object.values(tradObj)) {
                if (!abObj || typeof abObj !== 'object') continue;
                for (const fc of abObj.focusCantrips || []) {
                    cantripsQueue.push({
                        name: `${fc} (Focus)`,
                        actions: lookup.findSpell(fc)?.a || '',
                        prep: true,
                    });
                }
                for (const fs of abObj.focusSpells || []) {
                    focusSpells.push({
                        name: fs,
                        actions: lookup.findSpell(fs)?.a || '',
                    });
                }
            }
        }
    }

    sheet.fillColumns(
        [{ prefix: 'focus', max: LIMITS.FOCUS }],
        focusSpells,
        (rowKey, fs) => {
            fields[`${rowKey}-name`] = fs.name;
            fields[`${rowKey}-actions`] = fs.actions;
        },
        (fs) => overflowSpells.push(`Focus: ${fs.name}`)
    );

    // Cantrips
    const cantripRowsMax = countDynamicRows('cantrip', 'name') || LIMITS.DEFAULT_CANTRIPS;
    sheet.fillColumns(
        [{ prefix: 'cantrip', max: cantripRowsMax }],
        cantripsQueue,
        (rowKey, c) => {
            fields[`${rowKey}-name`] = c.name;
            fields[`${rowKey}-actions`] = c.actions;
            fields[`${rowKey}-prep`] = Boolean(c.prep);
        },
        (c) => overflowSpells.push(`Cantrip: ${c.name}`)
    );

    // Innate Spells
    const innateRows = [];
    for (const ic of innateCasters) {
        const perDay = Array.isArray(ic.perDay) ? ic.perDay : [];
        for (const grp of ic.spells || []) {
            const sLvl = Number(grp.spellLevel) || 0;
            const freqCount = perDay[sLvl];
            const freq = sLvl === 0 && !freqCount ? 'At Will' : (freqCount ? `${freqCount}/day` : '1/day');
            for (const sName of grp.list || []) {
                innateRows.push({
                    name: sName,
                    actions: lookup.findSpell(sName)?.a || '',
                    freq,
                });
            }
        }
    }

    sheet.fillColumns(
        [{ prefix: 'innate', max: LIMITS.INNATE }],
        innateRows,
        (rowKey, inn) => {
            fields[`${rowKey}-name`] = inn.name;
            fields[`${rowKey}-actions`] = inn.actions;
            fields[`${rowKey}-freq`] = inn.freq;
        },
        (inn) => overflowSpells.push(`Innate (${inn.freq}): ${inn.name}`)
    );

    // Rituals
    const rituals = (Array.isArray(build.rituals) ? build.rituals : [])
        .map(r => ({
            name: typeof r === 'string' ? r : (r?.name || ''),
            rank: typeof r === 'object' && r?.level != null ? String(r.level) : '',
            cost: typeof r === 'object' && r?.cost != null ? String(r.cost) : '',
        }))
        .filter(r => r.name);

    sheet.fillColumns(
        [{ prefix: 'ritual-col1', max: LIMITS.RITUAL_COL }, { prefix: 'ritual-col2', max: LIMITS.RITUAL_COL }],
        rituals,
        (rowKey, r) => {
            fields[`${rowKey}-name`] = r.name;
            fields[`${rowKey}-rank`] = r.rank;
            fields[`${rowKey}-cost`] = r.cost;
        },
        (r) => overflowSpells.push(`Ritual: ${r.name}`)
    );

    sheet.addNoteSection('Overflow Spells', overflowSpells);
}
