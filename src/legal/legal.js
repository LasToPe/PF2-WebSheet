/**
 * Fetches and renders tos.md and privacy.md into the legal document containers.
 */

const DOCUMENTS = [
    { id: 'terms-of-service', path: './tos.md' },
    { id: 'privacy-policy', path: './privacy.md' },
];

/**
 * Escapes HTML special characters to prevent raw HTML injection.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Converts inline Markdown (links, bold, italic, inline code) to HTML.
 * @param {string} text
 * @returns {string}
 */
function renderInline(text) {
    const codeSpans = [];
    let out = escapeHtml(text).replace(/`([^`]+)`/g, (_, code) => {
        const index = codeSpans.push(`<code>${code}</code>`) - 1;
        return `\u0000CODE${index}\u0000`;
    });

    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });

    out = out
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');

    return out.replace(/\u0000CODE(\d+)\u0000/g, (_, index) => codeSpans[Number(index)]);
}

/**
 * Joins lines inside a paragraph or blockquote, respecting Markdown hard breaks (two trailing spaces).
 * @param {string[]} lines
 * @returns {string}
 */
function joinLines(lines) {
    return lines
        .map((line, index) => {
            const hasHardBreak = / {2,}$/.test(line);
            const content = renderInline(line.trimEnd());
            if (index === lines.length - 1) return content;
            return hasHardBreak ? `${content}<br>` : `${content} `;
        })
        .join('');
}

/**
 * Converts a Markdown string into semantic HTML.
 * Supports headings (#..###), horizontal rules (---), blockquotes (>),
 * unordered lists (-), paragraphs, hard line breaks, links, bold, italic, and code.
 * @param {string} markdown
 * @returns {string}
 */
function markdownToHtml(markdown) {
    const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];

        if (!line.trim()) {
            i++;
            continue;
        }

        if (/^---+\s*$/.test(line)) {
            html.push('<hr>');
            i++;
            continue;
        }

        const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
            const level = headingMatch[1].length;
            const cls = level === 1 ? ' class="legal-doc-title"' : '';
            html.push(`<h${level}${cls}>${renderInline(headingMatch[2].trim())}</h${level}>`);
            i++;
            continue;
        }

        if (line.startsWith('>')) {
            const quoteLines = [];
            while (i < lines.length && lines[i].startsWith('>')) {
                quoteLines.push(lines[i].replace(/^>\s?/, ''));
                i++;
            }
            html.push(`<blockquote><p>${joinLines(quoteLines)}</p></blockquote>`);
            continue;
        }

        if (/^-\s+/.test(line)) {
            const items = [];
            while (i < lines.length && /^-\s+/.test(lines[i])) {
                items.push(`<li>${renderInline(lines[i].replace(/^-\s+/, ''))}</li>`);
                i++;
            }
            html.push(`<ul>${items.join('')}</ul>`);
            continue;
        }

        const paraLines = [];
        while (
            i < lines.length &&
            lines[i].trim() !== '' &&
            !/^---+\s*$/.test(lines[i]) &&
            !/^#{1,3}\s+/.test(lines[i]) &&
            !lines[i].startsWith('>') &&
            !/^-\s+/.test(lines[i])
        ) {
            paraLines.push(lines[i]);
            i++;
        }
        html.push(`<p>${joinLines(paraLines)}</p>`);
    }

    return html.join('\n');
}

/**
 * Fetches a Markdown file and renders it into the target container element.
 * @param {{ id: string, path: string }} doc
 */
async function loadDocument(doc) {
    const container = document.getElementById(doc.id);
    if (!container) return;

    try {
        const response = await fetch(doc.path);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const markdown = await response.text();
        container.innerHTML = markdownToHtml(markdown);
    } catch (error) {
        container.innerHTML =
            `<p class="legal-status">Unable to load <a href="${doc.path}">${doc.path}</a> (${escapeHtml(error.message)}). ` +
            'If viewing locally via <code>file://</code>, serve the <code>src</code> directory over HTTP.</p>';
    }
}

function scrollToHash() {
    if (!window.location.hash) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    const target = document.getElementById(id);
    if (target) {
        target.scrollIntoView({ block: 'start' });
    }
}

Promise.all(DOCUMENTS.map(loadDocument)).then(scrollToHash);
