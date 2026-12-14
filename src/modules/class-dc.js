const ATTR_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export function initClassDC(engine) {
    if (!engine) {
        console.error('Calculation engine not attached.');
        return;
    }

    // --- A. Register Sources ---
    const baseInput = document.getElementById('class-dc-base');
    const initialBase = baseInput && baseInput.value !== "" ? Number(baseInput.value) : 10;
    engine.registerSource('class-dc-base', initialBase);

    const keyAttrSelect = document.getElementById('class-dc-key-attr');
    const initialKeyAttr = keyAttrSelect ? keyAttrSelect.value : '';
    engine.registerSource('class-dc-key-attr', initialKeyAttr);

    engine.registerSource('class-dc-rank', 0); // 0 = U, 2 = T, 4 = E, 6 = M, 8 = L

    const itemInput = document.getElementById('class-dc-item');
    const initialItem = itemInput && itemInput.value !== "" ? Number(itemInput.value) : 0;
    engine.registerSource('class-dc-item', initialItem);

    // --- B. Register Formula Nodes ---
    engine.registerFormula(
        'class-dc-key',
        ['class-dc-key-attr', ...ATTR_KEYS],
        (vals) => {
            const attr = vals['class-dc-key-attr'];
            return attr ? (vals[attr] || 0) : 0;
        }
    );

    engine.registerFormula(
        'class-dc-prof',
        ['level', 'class-dc-rank'],
        (vals) => {
            const rank = vals['class-dc-rank'] || 0;
            const level = vals['level'] || 0;
            return rank === 0 ? 0 : rank + level;
        }
    );

    engine.registerFormula(
        'class-dc-total',
        ['class-dc-base', 'class-dc-key', 'class-dc-prof', 'class-dc-item'],
        (vals) =>
            (vals['class-dc-base'] || 10) +
            (vals['class-dc-key'] || 0) +
            (vals['class-dc-prof'] || 0) +
            (vals['class-dc-item'] || 0)
    );

    // --- C. Subscribe Readonly Display Inputs ---
    const keyInput = document.getElementById('class-dc-key');
    if (keyInput) {
        engine.subscribe('class-dc-key', (val) => { keyInput.value = val; });
    }

    const profInput = document.getElementById('class-dc-prof');
    if (profInput) {
        engine.subscribe('class-dc-prof', (val) => { profInput.value = val; });
    }

    const totalInput = document.getElementById('class-dc-total');
    if (totalInput) {
        engine.subscribe('class-dc-total', (val) => { totalInput.value = val; });
    }
}