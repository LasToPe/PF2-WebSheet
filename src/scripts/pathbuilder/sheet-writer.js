export const RANK_LABEL = { 0: 'U', 2: 'T', 4: 'E', 6: 'M', 8: 'L' };

export const LIMITS = {
    HELD: 15,
    CONSUMABLE: 10,
    WORN: 15,
    MAX_INVESTED: 10,
    FOCUS: 15,
    INNATE: 8,
    RITUAL_COL: 5,
    DEFAULT_CANTRIPS: 25,
    DEFAULT_SPELL_COL: 27,
    MAX_FOCUS_POINTS: 3,
};

export function cleanNotSet(val) {
    if (val == null) return '';
    const str = String(val).trim();
    return /^not set$/i.test(str) ? '' : str;
}

export function getModItemBonus(mods, label) {
    if (!mods || typeof mods !== 'object') return 0;
    const target = label.toLowerCase();
    for (const [k, v] of Object.entries(mods)) {
        if (k.toLowerCase() === target && v && typeof v === 'object') {
            return Number(v['Item Bonus']) || 0;
        }
    }
    return 0;
}

export function countDynamicRows(prefix, suffix = 'name') {
    let count = 0;
    while (document.getElementById(`${prefix}-${count + 1}-${suffix}`)) {
        count++;
    }
    return count;
}

export function createSheetWriter() {
    const sources = {};
    const fields = {};
    const notesSections = [];
    const warnings = [];

    const appendField = (key, text, separator = '\n') => {
        if (!text) return;
        fields[key] = fields[key] ? `${fields[key]}${separator}${text}` : text;
    };

    const appendClassSlot = (level, text) => {
        appendField(`level-${level}-class-feat`, text, level === 1 ? '\n' : ', ');
    };

    const addNoteSection = (heading, lines) => {
        if (lines?.length) {
            notesSections.push(`## ${heading}\n${lines.join('\n')}`);
        }
    };

    const addNoteBlock = (text) => {
        if (text) notesSections.push(text);
    };

    const addWarning = (message) => {
        if (message) warnings.push(message);
    };

    const fillColumns = (columns, items, writeRow, onOverflow) => {
        let offset = 0;
        for (const { prefix, max } of columns) {
            for (let row = 1; row <= max && offset < items.length; row++, offset++) {
                writeRow(`${prefix}-${row}`, items[offset], row);
            }
        }
        while (offset < items.length) {
            onOverflow?.(items[offset++]);
        }
    };

    const result = () => {
        if (notesSections.length > 0) {
            fields['notes-page-enabled'] = true;
            fields['full-page-notes'] = notesSections.join('\n\n');
        }
        return { sources, fields, warnings };
    };

    return {
        sources,
        fields,
        appendField,
        appendClassSlot,
        addNoteSection,
        addNoteBlock,
        addWarning,
        fillColumns,
        result,
    };
}