import { renderTemplate } from "../scripts/template-renderer.js";
import { scheduleSave } from "../scripts/storage.js";

const WEAPONS_DATA = [
    { id: 'weapon-1', type: 'melee', attr: 'str' },
    { id: 'weapon-2', type: 'melee', attr: 'str' },
    { id: 'weapon-3', type: 'melee', attr: 'str' },
    { id: 'weapon-4', type: 'ranged', attr: 'dex' },
    { id: 'weapon-5', type: 'ranged', attr: 'dex' },
];

const ATTR_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const TYPE_LABELS = {
    melee: 'Melee Weapon',
    ranged: 'Ranged Weapon',
    custom: 'Custom Weapon',
};

const ATTR_LABELS = {
    str: 'Str',
    dex: 'Dex',
    con: 'Con',
    int: 'Int',
    wis: 'Wis',
    cha: 'Cha',
};

const PROF_CATEGORY_MAP = {
    unarmed: 'prof-unarmed-rank',
    simple: 'prof-simple-rank',
    martial: 'prof-martial-rank',
    advanced: 'prof-advanced-rank',
    other: 'prof-other-rank',
};

const WEAPON_PROF_RANKS = Object.values(PROF_CATEGORY_MAP);
const AUTO_WEAPON_PROF_RANKS = [
    'prof-unarmed-rank',
    'prof-simple-rank',
    'prof-martial-rank',
    'prof-advanced-rank',
];

let activeDismissPopover = null;
let outsideClickListenerAttached = false;

function closeActivePopover() {
    if (activeDismissPopover) {
        activeDismissPopover();
        activeDismissPopover = null;
    }
}

export function initWeapons(engine) {
    const container = document.getElementById('strikes');
    if (!container) {
        console.error("Container 'strikes' not found.");
        return;
    }

    if (!engine) {
        console.error('Calculation engine not attached.');
        return;
    }

    // Register shared weapon proficiency rank sources and highest standard proficiency once
    WEAPON_PROF_RANKS.forEach(rankKey => {
        engine.registerSource(rankKey, 0);
    });

    engine.registerFormula(
        'weapon-highest-prof',
        ['level', ...AUTO_WEAPON_PROF_RANKS],
        (vals) => {
            const highestRank = Math.max(...AUTO_WEAPON_PROF_RANKS.map(key => vals[key] || 0));
            const level = vals['level'] || 0;
            return highestRank === 0 ? 0 : highestRank + level;
        }
    );

    // Render weapon blocks and initialize default select states
    const fragment = renderTemplate('weapon-block-template', WEAPONS_DATA, ['id', 'attr'], (clone, weapon) => {
        const titleEl = clone.getElementById(`${weapon.id}-title`);
        const attrLabel = clone.getElementById(`${weapon.id}-attr-label`);
        const typeSelect = clone.getElementById(`${weapon.id}-type`);
        const attrSelect = clone.getElementById(`${weapon.id}-attr-select`);
        const profCatSelect = clone.getElementById(`${weapon.id}-prof-cat`);
        const attrField = clone.querySelector('.weapon-popover-attr-field');

        if (titleEl) titleEl.textContent = TYPE_LABELS[weapon.type] || 'Melee Weapon';
        if (attrLabel) attrLabel.textContent = ATTR_LABELS[weapon.attr] || 'Str';
        if (typeSelect) typeSelect.value = weapon.type;
        if (attrSelect) {
            attrSelect.value = weapon.attr;
            attrSelect.disabled = weapon.type !== 'custom';
        }
        if (attrField) attrField.hidden = weapon.type !== 'custom';
        if (profCatSelect) profCatSelect.value = 'auto';
    });
    container.appendChild(fragment);

    if (!outsideClickListenerAttached) {
        outsideClickListenerAttached = true;
        document.addEventListener('pointerdown', (e) => {
            if (!activeDismissPopover) return;
            const openPopover = document.querySelector('.weapon-popover:not([hidden])');
            if (!openPopover) return;
            const block = openPopover.closest('.weapon-block');
            const editBtn = block?.querySelector('.weapon-edit-btn');
            if (!openPopover.contains(e.target) && !editBtn?.contains(e.target)) {
                closeActivePopover();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && activeDismissPopover) {
                const openPopover = document.querySelector('.weapon-popover:not([hidden])');
                const editBtn = openPopover?.closest('.weapon-block')?.querySelector('.weapon-edit-btn');
                closeActivePopover();
                editBtn?.focus();
            }
        });
    }

    WEAPONS_DATA.forEach(weapon => setupWeaponNodes(weapon, engine));
}

function setupWeaponNodes(weapon, engine) {
    const id = weapon.id;

    // --- A. Register Sources ---
    const titleEl = document.getElementById(`${id}-title`);
    const attrLabel = document.getElementById(`${id}-attr-label`);
    const editBtn = document.getElementById(`${id}-edit-btn`);
    const popover = document.getElementById(`${id}-popover`);
    const block = popover?.closest('.weapon-block');
    const typeSelect = document.getElementById(`${id}-type`);
    const attrSelect = document.getElementById(`${id}-attr-select`);
    const profCatSelect = document.getElementById(`${id}-prof-cat`);
    const attrField = popover?.querySelector('.weapon-popover-attr-field');
    const closeBtn = popover?.querySelector('.weapon-popover-close');
    const cancelBtn = popover?.querySelector('.weapon-popover-cancel');
    const applyBtn = popover?.querySelector('.weapon-popover-apply');
    const itemInput = document.getElementById(`${id}-attack-item`);
    const initialItem = itemInput && itemInput.value !== "" ? Number(itemInput.value) : 0;
    const notesInput = document.getElementById(`${id}-notes`);

    engine.registerSource(`${id}-type`, typeSelect?.value || weapon.type);
    engine.registerSource(`${id}-attr-select`, attrSelect?.value || weapon.attr);
    engine.registerSource(`${id}-prof-cat`, profCatSelect?.value || 'auto');
    engine.registerSource(`${id}-attack-item`, initialItem);
    engine.registerSource(`${id}-notes`, notesInput?.value || '');

    // --- B. Register Formula Nodes ---

    // 1. Active Attribute Key (Melee: Str or Dex when finesse & Dex > Str; Ranged: Dex; Custom: user-selected)
    engine.registerFormula(
        `${id}-attack-attr-key`,
        [`${id}-type`, `${id}-attr-select`, `${id}-notes`, 'str', 'dex'],
        (vals) => {
            const type = vals[`${id}-type`] || weapon.type;
            if (type === 'ranged') return 'dex';
            if (type === 'melee') {
                const str = vals['str'] || 0;
                const dex = vals['dex'] || 0;
                const isFinesse = /\bfinesse\b/i.test(vals[`${id}-notes`] || '');
                return isFinesse && dex > str ? 'dex' : 'str';
            }
            return vals[`${id}-attr-select`] || weapon.attr;
        }
    );

    // 2. Attribute Modifier
    engine.registerFormula(
        `${id}-attack-attr`,
        [`${id}-attack-attr-key`, ...ATTR_KEYS],
        (vals) => {
            const activeKey = vals[`${id}-attack-attr-key`] || weapon.attr;
            return vals[activeKey] || 0;
        }
    );

    // 3. Proficiency Bonus (Auto = highest weapon prof; otherwise selected category)
    engine.registerFormula(
        `${id}-attack-prof`,
        [`${id}-prof-cat`, 'weapon-highest-prof', 'level', ...WEAPON_PROF_RANKS],
        (vals) => {
            const cat = vals[`${id}-prof-cat`] || 'auto';
            const rankKey = PROF_CATEGORY_MAP[cat];
            if (!rankKey) return vals['weapon-highest-prof'] || 0;

            const rank = vals[rankKey] || 0;
            const level = vals['level'] || 0;
            return rank === 0 ? 0 : rank + level;
        }
    );

    // 4. Final Attack Total: Attr + Prof + Item
    engine.registerFormula(
        `${id}-attack-total`,
        [`${id}-attack-attr`, `${id}-attack-prof`, `${id}-attack-item`],
        (vals) =>
            (vals[`${id}-attack-attr`] || 0) +
            (vals[`${id}-attack-prof`] || 0) +
            (vals[`${id}-attack-item`] || 0)
    );

    // --- C. Popover Interaction ---
    const syncPopoverToEngine = () => {
        const currentType = engine.get(`${id}-type`) || weapon.type;
        const currentProf = engine.get(`${id}-prof-cat`) || 'auto';
        const currentAttr = engine.get(`${id}-attr-select`) || weapon.attr;
        const isCustom = currentType === 'custom';

        if (typeSelect) typeSelect.value = currentType;
        if (profCatSelect) profCatSelect.value = currentProf;
        if (attrSelect) {
            attrSelect.value = currentAttr;
            attrSelect.disabled = !isCustom;
        }
        if (attrField) attrField.hidden = !isCustom;
    };

    const hidePopover = () => {
        if (!popover) return;
        popover.hidden = true;
        block?.classList.remove('is-popover-open');
        editBtn?.setAttribute('aria-expanded', 'false');
    };

    const dismissPopover = () => {
        syncPopoverToEngine();
        hidePopover();
    };

    const openPopover = () => {
        if (!popover) return;
        if (activeDismissPopover && activeDismissPopover !== dismissPopover) {
            closeActivePopover();
        }
        syncPopoverToEngine();
        popover.hidden = false;
        block?.classList.add('is-popover-open');
        editBtn?.setAttribute('aria-expanded', 'true');
        activeDismissPopover = dismissPopover;
        typeSelect?.focus();
    };

    if (popover) {
        // Prevent intermediate draft select changes from triggering app.js's global field handler
        popover.addEventListener('change', (e) => {
            e.stopPropagation();
            if (e.target === typeSelect) {
                const isCustom = typeSelect.value === 'custom';
                if (attrField) attrField.hidden = !isCustom;
                if (attrSelect) attrSelect.disabled = !isCustom;
            }
        });
        popover.addEventListener('input', (e) => e.stopPropagation());
    }

    editBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (popover?.hidden) {
            openPopover();
        } else {
            closeActivePopover();
        }
    });

    closeBtn?.addEventListener('click', () => {
        closeActivePopover();
        editBtn?.focus();
    });

    cancelBtn?.addEventListener('click', () => {
        closeActivePopover();
        editBtn?.focus();
    });

    applyBtn?.addEventListener('click', () => {
        if (typeSelect) engine.updateSource(`${id}-type`, typeSelect.value);
        if (profCatSelect) engine.updateSource(`${id}-prof-cat`, profCatSelect.value);
        if (attrSelect) engine.updateSource(`${id}-attr-select`, attrSelect.value);
        scheduleSave(engine);
        activeDismissPopover = null;
        hidePopover();
        editBtn?.focus();
    });

    // --- D. Subscribe UI Controls & Readonly Display Inputs ---
    engine.subscribe(`${id}-type`, (type) => {
        if (titleEl) titleEl.textContent = TYPE_LABELS[type] || 'Melee Weapon';
        const isCustom = type === 'custom';
        if (attrField) attrField.hidden = !isCustom;
        if (attrSelect) attrSelect.disabled = !isCustom;
    });

    engine.subscribe(`${id}-attack-attr-key`, (activeKey) => {
        if (attrLabel) attrLabel.textContent = ATTR_LABELS[activeKey] || 'Str';
        if (attrSelect) attrSelect.value = activeKey;
    });

    const attrInput = document.getElementById(`${id}-attack-attr`);
    const profInput = document.getElementById(`${id}-attack-prof`);
    const totalInput = document.getElementById(`${id}-attack-total`);

    if (attrInput) {
        engine.subscribe(`${id}-attack-attr`, (val) => { attrInput.value = val; });
    }
    if (profInput) {
        engine.subscribe(`${id}-attack-prof`, (val) => { profInput.value = val; });
    }
    if (totalInput) {
        engine.subscribe(`${id}-attack-total`, (val) => { totalInput.value = val; });
    }
}