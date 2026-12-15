/**
 * Proficiency Container - A standalone Web Component for PF2e proficiency indicators
 * 
 * Usage examples:
 * 
 * // Declarative HTML usage with custom attributes:
 * <prof-container id="acrobatics" label="Acrobatics"></prof-container>
 * 
 * // Programmatic creation:
 * const container = document.createElement('prof-container');
 * container.setAttribute('id', 'medicine');
 * container.setAttribute('label', 'Medicine');
 * document.body.appendChild(container);
 */

class ProficiencyContainer extends HTMLElement {
    static get observedAttributes() {
        return ['id', 'label'];
    }

    constructor() {
        super();
        this.profLevels = [
            { id: 'trained', label: 'T', tier: 1, bonus: 2 },
            { id: 'expert', label: 'E', tier: 2, bonus: 4 },
            { id: 'master', label: 'M', tier: 3, bonus: 6 },
            { id: 'legendary', label: 'L', tier: 4, bonus: 8 }
        ];

        this._lastCheckedRadio = null;
        this.attachShadow({ mode: 'open' });
    }

    get componentId() {
        if (this.getAttribute('id')) {
            return this.getAttribute('id');
        }

        if (!this._generatedId) {
            const length = 8;
            const bytes = new Uint8Array(Math.ceil(8 / 2));
            crypto.getRandomValues(bytes);
            this._generatedId = Array.from(bytes, byte => byte.toString(16).padStart(2, '0'))
                .join('')
                .slice(0, length);
        }
        return this._generatedId;
    }

    get value() {
        const checked = this.shadowRoot.querySelector('input[type="radio"]:checked');
        return checked ? checked.value : 'untrained';
    }

    set value(levelId) {
        const normalized = this.profLevels.some(l => l.id === levelId) ? levelId : 'untrained';
        const radios = this.shadowRoot.querySelectorAll('input[type="radio"]');
        let matchedRadio = null;

        radios.forEach(radio => {
            const isMatch = radio.value === normalized;
            radio.checked = isMatch;
            if (isMatch) matchedRadio = radio;
        });

        this._lastCheckedRadio = matchedRadio;
        this.dataset.prof = normalized;
        this.dataset.rank = matchedRadio ? matchedRadio.dataset.bonus : 0;
    }

    get rank() {
        const checked = this.shadowRoot.querySelector('input[type="radio"]:checked');
        return checked ? Number(checked.dataset.bonus) : 0;
    }

    set rank(bonus) {
        const numericBonus = Number(bonus) || 0;
        const level = this.profLevels.find(l => l.bonus === numericBonus);
        this.value = level ? level.id : 'untrained';
    }

    connectedCallback() {
        this._renderTemplate();
        this._attachEventListeners();

        // Tag the host custom element for document-level event delegation
        this.dataset.stat = this.componentId;
        this.dataset.calc = 'rank';
        this.dataset.prof = this.value;
        this.dataset.rank = this.rank;
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (!this.isConnected || oldValue === newValue) return;

        if (name === 'label') {
            this._updateLabel();
        } else if (name === 'id') {
            const currentValue = this.value;
            this.dataset.stat = this.componentId;
            this._renderTemplate();
            this._attachEventListeners();
            this.value = currentValue;
        }
    }

    _updateLabel() {
        const container = this.shadowRoot.querySelector('.prof-container');
        if (!container) return;

        const labelText = (this.getAttribute('label') || '').trim();
        let labelEl = container.querySelector('.prof-label');

        if (labelText) {
            if (!labelEl) {
                labelEl = document.createElement('span');
                labelEl.className = 'prof-label';
                labelEl.setAttribute('part', 'label');
                container.prepend(labelEl);
            }
            labelEl.textContent = labelText;
        } else if (labelEl) {
            labelEl.remove();
        }
    }

    _attachEventListeners() {
        const radios = this.shadowRoot.querySelectorAll('input[type="radio"]');

        radios.forEach(radio => {
            // Allows unchecking an active radio to return to "Untrained"
            radio.addEventListener('click', () => {
                if (this._lastCheckedRadio === radio) {
                    radio.checked = false;
                    this._lastCheckedRadio = null;
                    this.dataset.prof = 'untrained';
                    this.dataset.rank = 0;
                } else {
                    this._lastCheckedRadio = radio;
                    this.dataset.prof = radio.value;
                    this.dataset.rank = radio.dataset.bonus;
                }

                this.dispatchEvent(new CustomEvent('prof-change', {
                    bubbles: true,
                    composed: true,
                    detail: {
                        id: this.componentId,
                        rank: this.rank,
                        level: this.value
                    }
                }));
            });
        });
    }

    _renderTemplate() {
        const idAttribute = this.componentId;

        this.shadowRoot.innerHTML = `
            <link rel="stylesheet" href="./styles/proficiency-container.css" />
            <span class="prof-container">
                <span class="prof-checks">
                    ${this.profLevels.map((level, index) => `
                        <span class="prof-check-container" style="z-index: ${4 - index}">
                            <input type="radio" 
                                   name="${idAttribute}-proficiency"
                                   id="prof-${idAttribute}-${level.id}"
                                   value="${level.id}"
                                   data-stat="${idAttribute}"
                                   data-calc="prof"
                                   data-prof="${level.id}"
                                   data-bonus="${level.bonus}">
                            <label for="prof-${idAttribute}-${level.id}">${level.label}</label>
                        </span>
                    `).join('')}
                </span>
            </span>
        `;

        this._updateLabel();
    }
}

// Register custom element
if (typeof customElements !== 'undefined' && !customElements.get('prof-container')) {
    customElements.define('prof-container', ProficiencyContainer);
}

// Provide global API for programmatic usage
if (typeof window !== 'undefined') {
    window.ProficiencyContainer = ProficiencyContainer;
}