import { CalculationEngine } from './calc-graph.js';
import {
    initStorage,
    scheduleSave,
    saveSheetNow,
} from './storage.js';

import { initMenuUI } from '../modules/menu-ui.js';

import { initAttributes } from '../modules/attributes.js';
import { initArmorAndShield } from '../modules/armor.js';
import { initSaves } from '../modules/saves.js';
import { initSkills } from '../modules/skills.js';
import { initPerception } from '../modules/perception.js';
import { initWeapons } from '../modules/weapons.js';
import { initClassDC } from '../modules/class-dc.js';
import { initInventory } from '../modules/inventory.js';
import { initSpells } from '../modules/spells.js';
import { initNotesPage } from '../modules/notes.js';
import { initPageSwitcher } from '../modules/page-switcher.js';

// Export a single shared instance
export const engine = new CalculationEngine();

// Register global roots immediately so downstream formulas don't compute against undefined
engine.registerSource('level', 1);
['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(attr => {
    engine.registerSource(attr, 0);
});

function handleFieldUpdate(target) {
    if (!target || target.tagName === 'PROF-CONTAINER' || target.dataset.calc === 'rank') {
        return;
    }

    const { stat, calc } = target.dataset;
    if (stat) {
        const key = calc && calc !== 'attr' ? target.id : stat;
        const val = target.type === 'number'
            ? (target.value === '' ? null : Number(target.value))
            : target.value;
        engine.updateSource(key, val);
    }

    scheduleSave(engine);
}

function resetDOMToDefaults() {
    document.querySelectorAll('input, textarea, select').forEach(el => {
        if (el.closest('[data-no-save]')) return;

        if (el.tagName === 'SELECT') {
            let hasDefault = false;
            for (const opt of el.options) {
                opt.selected = opt.defaultSelected;
                if (opt.defaultSelected) hasDefault = true;
            }
            if (!hasDefault && el.options.length > 0) {
                el.selectedIndex = 0;
            }
        } else if (el.type === 'checkbox' || el.type === 'radio') {
            el.checked = el.defaultChecked;
        } else if (!['button', 'submit', 'reset', 'image', 'file'].includes(el.type)) {
            el.value = el.defaultValue;
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    // Clear any browser-restored form values (e.g. iPad Safari reload/history restoration)
    // before modules read initial values and initStorage captures defaultSnapshot.
    resetDOMToDefaults();

    // Initialize global root inputs (Tier 0)
    const levelInput = document.getElementById('level');
    const initialLevel = Number(levelInput?.value) || 1;
    engine.registerSource('level', initialLevel);

    // Initialize UI modules in dependency order
    initAttributes(engine);
    initArmorAndShield(engine);
    initSaves(engine);
    initSkills(engine);
    initPerception(engine);
    initWeapons(engine);
    initClassDC(engine);
    initInventory(engine);
    initSpells(engine);
    initNotesPage(engine);
    
    initStorage(engine);
    
    initMenuUI(engine);
    initPageSwitcher();

    // Attach global delegation listener for user edits
    document.addEventListener('input', (e) => handleFieldUpdate(e.target));
    document.addEventListener('change', (e) => handleFieldUpdate(e.target));

    document.addEventListener('prof-change', (e) => {
        const { id, rank } = e.detail; // rank is 0, 2, 4, 6, or 8
        engine.updateSource(`${id}-rank`, rank);
        scheduleSave(engine);
    });

    window.addEventListener('beforeunload', () => saveSheetNow(engine));
    window.addEventListener('pagehide', () => saveSheetNow(engine));
});