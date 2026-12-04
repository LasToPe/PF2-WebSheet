import { renderTemplate } from "../scripts/template-renderer.js";

export function initSpells(engine) {
    initSpellSlots();
    initFixedSpellTables();
    initDynamicSpellTables();

    setupSpellsNoded(engine);
}

/**
 * Injects input fields for the 10 ranks of spell slots (Spells per Day & Remaining)
 */
function initSpellSlots() {
    const perDayTrack = document.getElementById("spells-per-day-slots");
    const remainingTrack = document.getElementById("spells-remaining-slots");

    if (perDayTrack) {
        for (let i = 1; i <= 10; i++) {
            const box = document.createElement("div");
            box.className = "spells-per-day-container";
            box.innerHTML = `<input type="number" id="spell-slot-day-${i}" min="0">`;
            perDayTrack.appendChild(box);
        }
    }

    if (remainingTrack) {
        for (let i = 1; i <= 10; i++) {
            const box = document.createElement("div");
            box.className = "remaining-slot-box";
            box.innerHTML = `<input type="number" id="spell-slot-rem-${i}" min="0">`;
            remainingTrack.appendChild(box);
        }
    }
}

/**
 * Populates all rows for Cantrips, Focus Spells, Innate Spells, Spells, and Rituals
 */
function initFixedSpellTables() {
    const FIXED_TABLES_CONFIG = [
        {
            containerId: "focus-rows-container",
            templateId: "focus-spell-row-template",
            prefix: "focus",
            count: 15
        },
        {
            containerId: "innate-rows-container",
            templateId: "innate-spell-row-template",
            prefix: "innate",
            count: 8
        },
        {
            containerId: "rituals-left-subcolumn",
            templateId: "ritual-row-template",
            prefix: "ritual-col1",
            count: 5
        },
        {
            containerId: "rituals-right-subcolumn",
            templateId: "ritual-row-template",
            prefix: "ritual-col2",
            count: 5
        }
    ];

    FIXED_TABLES_CONFIG.forEach(({ containerId, templateId, prefix, count }) => {
        const container = document.getElementById(containerId);
        if (!container) return;

        const rowData = Array.from({ length: count }, (_, i) => ({
            id: `${prefix}-${i + 1}`
        }));

        const fragment = renderTemplate(templateId, rowData, ["id"]);
        container.appendChild(fragment);
    });
}

function initDynamicSpellTables() {
    const DYNAMIC_TABLES_CONFIG = [
        {
            sectionId: "cantrips-section",
            containerId: "cantrips-rows-container",
            templateId: "cantrip-row-template",
            prefix: "cantrip",
            count: 25
        },
        {
            sectionId: "main-spells-section",
            containerId: "spells-left-subcolumn",
            templateId: "main-spell-row-template",
            prefix: "spell-col1",
            count: 27
        },
        {
            sectionId: "main-spells-section",
            containerId: "spells-right-subcolumn",
            templateId: "main-spell-row-template",
            prefix: "spell-col2",
            count: 27
        }
    ];

    const ROW_HEIGHT = 20;

    DYNAMIC_TABLES_CONFIG.forEach(({ sectionId, containerId, templateId, prefix, count }) => {
        const section = document.getElementById(sectionId);
        const container = document.getElementById(containerId);
        if (!section || !container) return;

        // Measure table's allocated height
        let nonTableHeight = 0;
        for (const child of section.children) {
            if (!child.contains(container)) {
                nonTableHeight += child.offsetHeight
                    + parseFloat(window.getComputedStyle(child).marginTop)
                    + parseFloat(window.getComputedStyle(child).marginBottom);
            } else {
                nonTableHeight += parseFloat(window.getComputedStyle(child).marginTop)
                    + parseFloat(window.getComputedStyle(child).marginBottom);
            }
        }

        const tableHeader = container.closest(".spell-table").querySelector(".spell-table-header");
        const availableHeight = section.clientHeight - nonTableHeight - tableHeader.offsetHeight;
        console.log(availableHeight);
        const rowCount = Math.max(1, Math.floor(availableHeight / ROW_HEIGHT));
        console.log(rowCount);

        const rowData = Array.from({ length: rowCount }, (_, i) => ({
            id: `${prefix}-${i + 1}`
        }));

        const fragment = renderTemplate(templateId, rowData, ["id"]);
        container.appendChild(fragment);
    });
}

const ATTR_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

function setupSpellsNoded(engine) {
    if (!engine) {
        console.error("Calculation engine not attached.");
        return;
    }

    // --- A. Register Sources ---
    engine.registerSource("spell-attack-rank", 0); // 0 = U, 2 = T, 4 = E, 6 = M, 8 = L
    engine.registerSource("spell-dc-rank", 0); // 0 = U, 2 = T, 4 = E, 6 = M, 8 = L

    const attackKeySelect = document.getElementById("spell-attack-key-attr");
    const dcKeySelect = document.getElementById("spell-dc-key-attr");
    const initialKeyAttr = attackKeySelect?.value || dcKeySelect?.value || "";
    engine.registerSource("spell-key-attr", initialKeyAttr);

    const dcBaseInput = document.getElementById("spell-dc-base");
    const dcInitialBase = dcBaseInput && dcBaseInput.value !== "" ? Number(dcBaseInput.value) : 10;
    engine.registerSource("spell-dc-base", dcInitialBase);

    // --- B. Register Formula Nodes ---
    const resolveKeyAttr = (vals) => {
        const attr = vals["spell-key-attr"];
        return attr ? (vals[attr] || 0) : 0;
    };

    engine.registerFormula(
        "spell-attack-key",
        ["spell-key-attr", ...ATTR_KEYS],
        resolveKeyAttr
    );

    engine.registerFormula(
        "spell-attack-prof",
        ["level", "spell-attack-rank"],
        (vals) => {
            const rank = vals["spell-attack-rank"] || 0;
            const level = vals["level"] || 0;
            return rank === 0 ? 0 : rank + level;
        }
    );

    engine.registerFormula(
        "spell-attack-total",
        ["spell-attack-key", "spell-attack-prof"],
        (vals) => (vals["spell-attack-key"] || 0) + (vals["spell-attack-prof"] || 0)
    );

    engine.registerFormula(
        "spell-dc-key",
        ["spell-key-attr", ...ATTR_KEYS],
        resolveKeyAttr
    );

    engine.registerFormula(
        "spell-dc-prof",
        ["level", "spell-dc-rank"],
        (vals) => {
            const rank = vals["spell-dc-rank"] || 0;
            const level = vals["level"] || 0;
            return rank === 0 ? 0 : rank + level;
        }
    );

    engine.registerFormula(
        "spell-dc-total",
        ["spell-dc-base", "spell-dc-key", "spell-dc-prof"],
        (vals) =>
            (vals["spell-dc-base"] || 0) +
            (vals["spell-dc-key"] || 0) +
            (vals["spell-dc-prof"] || 0)
    );

    engine.registerFormula(
        "cantrip-rank",
        ["level"],
        (vals) => Math.ceil((vals["level"] ? vals["level"] : 1) / 2)
    );
    engine.registerFormula(
        "focus-spell-rank",
        ["level"],
        (vals) => Math.ceil((vals["level"] ? vals["level"] : 1) / 2)
    );

    // Keep both spell key dropdowns synchronized
    engine.subscribe("spell-key-attr", (val) => {
        const normalized = val ?? "";
        if (attackKeySelect && attackKeySelect.value !== normalized) {
            attackKeySelect.value = normalized;
        }
        if (dcKeySelect && dcKeySelect.value !== normalized) {
            dcKeySelect.value = normalized;
        }
    });

    // --- C. Subscribe Readonly Display Inputs ---
    bindDisplayInput(engine, "spell-attack-key");
    bindDisplayInput(engine, "spell-attack-prof");
    bindDisplayInput(engine, "spell-attack-total");
    bindDisplayInput(engine, "spell-dc-key");
    bindDisplayInput(engine, "spell-dc-prof");
    bindDisplayInput(engine, "spell-dc-total");
    bindDisplayInput(engine, "cantrip-rank");
    bindDisplayInput(engine, "focus-spell-rank");
}

function bindDisplayInput(engine, id) {
    const input = document.getElementById(id);
    if (!input) return;

    engine.subscribe(id, (val) => { input.value = val; });

    const initialVal = engine.get(id);
    if (initialVal !== 0) input.value = initialVal;
}