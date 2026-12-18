export function initPageSwitcher() {
    const nav = document.getElementById('page-switcher');
    if (!nav) return;

    const entries = Array.from(nav.querySelectorAll('.page-switch-btn[data-target]'))
        .map(btn => ({
            btn,
            page: document.getElementById(btn.dataset.target),
        }))
        .filter(entry => entry.page !== null);

    if (entries.length === 0) return;

    function updateCurrentPage() {
        const viewportCenter = window.innerHeight / 2;
        let closestEntry = null;
        let closestDiff = Infinity;

        for (const entry of entries) {
            if (entry.page.hidden) continue;

            const rect = entry.page.getBoundingClientRect();
            const pageCenter = rect.top + rect.height / 2;
            const diff = Math.abs(pageCenter - viewportCenter);

            if (diff < closestDiff) {
                closestDiff = diff;
                closestEntry = entry;
            }
        }

        for (const entry of entries) {
            const isCurrent = entry === closestEntry;
            entry.btn.classList.toggle('is-current', isCurrent);
            if (isCurrent) {
                entry.btn.setAttribute('aria-current', 'page');
            } else {
                entry.btn.removeAttribute('aria-current');
            }
        }
    }

    function syncVisibility() {
        for (const entry of entries) {
            entry.btn.hidden = entry.page.hidden;
        }
        updateCurrentPage();
    }

    for (const entry of entries) {
        entry.btn.addEventListener('click', () => {
            entry.page.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }

    // Keep switcher buttons in sync when pages (e.g. #page-5-notes) are shown/hidden
    const observer = new MutationObserver(syncVisibility);
    for (const entry of entries) {
        observer.observe(entry.page, { attributes: true, attributeFilter: ['hidden'] });
    }

    let ticking = false;
    function scheduleUpdate() {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
            updateCurrentPage();
            ticking = false;
        });
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });

    syncVisibility();
}