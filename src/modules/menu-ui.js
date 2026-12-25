import {
    createCharacter,
    switchCharacter,
    duplicateActiveCharacter,
    deleteCharacter,
    getCharacterState,
    exportSheetToFile,
    importSheetFromFile,
    importPathbuilderFromFile
} from '../scripts/storage.js';

export function initMenuUI(engine) {
    initCharacterSwitcherUI(engine);
}

function initCharacterSwitcherUI(engine) {
  const selectEl = document.getElementById('character-select');
  const newBtn = document.getElementById('new-character-btn');
  const dupBtn = document.getElementById('duplicate-character-btn');
  const deleteBtn = document.getElementById('delete-character-btn');
  const exportBtn = document.getElementById('export-character-btn');
  const importInput = document.getElementById('import-character-input');
  const importPathbuilderInput = document.getElementById('import-pathbuilder-input');
  const importPathbuilderLabel = document.getElementById('import-pathbuilder-label');
  const importPathbuilderText = importPathbuilderLabel?.querySelector('.import-label-text');

  function renderSwitcher(activeId, characters) {
    if (!selectEl) return;

    selectEl.innerHTML = '';
    const sorted = [...characters].sort((a, b) => a.name.localeCompare(b.name));

    for (const char of sorted) {
      const option = document.createElement('option');
      option.value = char.id;
      option.textContent = `${char.name} (Lv. ${char.level})`;
      option.selected = char.id === activeId;
      selectEl.appendChild(option);
    }
  }

  document.addEventListener('characters-updated', (e) => {
    renderSwitcher(e.detail.activeId, e.detail.characters);
  });

  // Initial render
  const { activeId, characters } = getCharacterState();
  renderSwitcher(activeId, characters);

  selectEl?.addEventListener('change', (e) => {
    switchCharacter(e.target.value, engine);
  });

  newBtn?.addEventListener('click', () => {
    createCharacter(engine);
  });

  dupBtn?.addEventListener('click', () => {
    duplicateActiveCharacter(engine);
  });

  deleteBtn?.addEventListener('click', () => {
    const { activeId: currentId, characters: list } = getCharacterState();
    const current = list.find(c => c.id === currentId);
    const label = current ? `${current.name} (Lv. ${current.level})` : 'this character';

    if (confirm(`Delete ${label}? This cannot be undone.`)) {
      deleteCharacter(currentId, engine);
    }
  });

  exportBtn?.addEventListener('click', () => {
    exportSheetToFile(engine);
  });

  importInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await importSheetFromFile(file, engine);
    } catch (err) {
      console.error('Failed to import character:', err);
      alert('Invalid character JSON file.');
    } finally {
      e.target.value = '';
    }
  });

  importPathbuilderInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    importPathbuilderInput.disabled = true;
    importPathbuilderLabel?.classList.add('is-loading');
    importPathbuilderLabel?.setAttribute('aria-busy', 'true');
    if (importPathbuilderText) importPathbuilderText.textContent = 'Importing...';

    try {
      const result = await importPathbuilderFromFile(file, engine);
      if (result?.warnings?.length) {
        alert(result.warnings.join('\n\n'));
      }
    } catch (err) {
      console.error('Failed to import Pathbuilder character:', err);
      alert(err?.message || 'Invalid Pathbuilder JSON file.');
    } finally {
      importPathbuilderInput.disabled = false;
      importPathbuilderLabel?.classList.remove('is-loading');
      importPathbuilderLabel?.removeAttribute('aria-busy');
      if (importPathbuilderText) importPathbuilderText.textContent = 'Import Pathbuilder';
      e.target.value = '';
    }
  });
}