import { scheduleSave } from '../scripts/storage.js';

export function initNotesPage(engine) {
    const pageEl = document.getElementById('page-5-notes');
    const enabledCheckbox = document.getElementById('notes-page-enabled');
    const twoColCheckbox = document.getElementById('notes-page-two-columns');
    const toggleBtn = document.getElementById('toggle-notes-page-btn');
    const textarea = document.getElementById('full-page-notes');
    const textareaCol2 = document.getElementById('full-page-notes-col2');

    function syncNotesPageUI() {
        const isEnabled = Boolean(enabledCheckbox?.checked);
        const isTwoColumns = Boolean(twoColCheckbox?.checked);

        if (pageEl) {
            pageEl.hidden = !isEnabled;
        }

        if (textareaCol2) {
            textareaCol2.hidden = !isTwoColumns;
        }

        if (toggleBtn) {
            toggleBtn.textContent = isEnabled ? 'Hide Notes Page' : 'Add Notes Page';
            toggleBtn.setAttribute('aria-pressed', String(isEnabled));
        }
    }

    toggleBtn?.addEventListener('click', () => {
        if (!enabledCheckbox) return;

        enabledCheckbox.checked = !enabledCheckbox.checked;
        syncNotesPageUI();
        scheduleSave(engine);

        if (enabledCheckbox.checked) {
            pageEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            textarea?.focus({ preventScroll: true });
        }
    });

    twoColCheckbox?.addEventListener('change', syncNotesPageUI);

    document.addEventListener('characters-updated', syncNotesPageUI);

    syncNotesPageUI();
}