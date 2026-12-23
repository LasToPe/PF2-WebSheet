import { normalizeLookupName } from './normalize.js';

const GENERIC_ADVANCEMENT_SLOTS =
    /^(ancestry and background|attribute boosts|ability boosts|initial proficiencies|skill increase|ancestry feat|general feat|skill feat|\w+ feat)$/;

export function parseClassNames(classStr, dualClassStr) {
    const classes = [];
    const archetypes = [];
    for (const raw of [classStr, dualClassStr]) {
        if (!raw) continue;
        const match = String(raw).match(/^([^(]+?)(?:\s*\(([^)]+)\))?$/);
        if (match?.[1]?.trim()) classes.push(match[1].trim());
        if (match?.[2]?.trim()) archetypes.push(match[2].trim());
    }
    return {
        classes: Array.from(new Set(classes)),
        archetypes: Array.from(new Set(archetypes)),
    };
}

function cleanCell(str) {
    return str
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#x27;|&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/&amp;/gi, '&')
        .replace(/\*+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseOrdinalLevel(cell) {
    const m = cleanCell(cell).match(/^(\d{1,2})(?:st|nd|rd|th)?\b/i);
    if (!m) return null;
    const n = Number(m[1]);
    return n >= 1 && n <= 20 ? n : null;
}

function recordCommaFeatures(featureLevels, levelNum, cellText) {
    if (levelNum == null) return;
    for (const part of cleanCell(cellText).split(',')) {
        const norm = normalizeLookupName(part);
        if (!norm || GENERIC_ADVANCEMENT_SLOTS.test(norm)) continue;
        if (!featureLevels.has(norm)) {
            featureLevels.set(norm, levelNum);
        }
    }
}

// 1. AoN <row><column>lvl</column><column>features</column></row> or HTML <tr><td>...</td></tr>
function extractFromTagTables(markdown, featureLevels) {
    const regex = /<(?:row|tr)[^>]*>\s*<(?:column|td|th)[^>]*>([\s\S]*?)<\/(?:column|td|th)>\s*<(?:column|td|th)[^>]*>([\s\S]*?)<\/(?:column|td|th)>[\s\S]*?<\/(?:row|tr)>/gi;
    let match;
    while ((match = regex.exec(markdown)) !== null) {
        recordCommaFeatures(featureLevels, parseOrdinalLevel(match[1]), match[2]);
    }
}

// 2. Markdown pipe table lines: | 3rd | General feat, skill increase, will expertise |
function extractFromPipeTables(markdown, featureLevels) {
    for (const line of markdown.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('|')) continue;
        const cells = trimmed.replace(/^\||\|$/g, '').split('|');
        if (cells.length >= 2) {
            recordCommaFeatures(featureLevels, parseOrdinalLevel(cells[0]), cells[1]);
        }
    }
}

// 3. <title level="2|3" right="... 3">Feature Name</title> (skip H1 page title)
function extractFromTitleTags(markdown, featureLevels) {
    const regex = /<title([^>]*)>([\s\S]*?)<\/title>/gi;
    let match;
    while ((match = regex.exec(markdown)) !== null) {
        const attrs = match[1] || '';
        if (/\blevel=["']?1["']?/i.test(attrs)) continue;
        const rightMatch = attrs.match(/\bright="[^"]*?\b(\d{1,2})(?:st|nd|rd|th)?\b[^"]*"/i);
        if (!rightMatch) continue;
        const lvl = Number(rightMatch[1]);
        const norm = normalizeLookupName(cleanCell(match[2]));
        if (norm && lvl >= 1 && lvl <= 20 && !featureLevels.has(norm)) {
            featureLevels.set(norm, lvl);
        }
    }
}

// 4. Feature headers followed closely by "Level X"
function extractFromHeadingLevels(markdown, featureLevels) {
    const regex = /(?:^#{2,4}\s*([^\n<]+)|<title[^>]*>([^<]+)<\/title>)\s*(?:[\r\n]+\s*|<traits[\s\S]*?<\/traits>\s*)*(?:\*{0,2}Level\s+(\d{1,2})\b|\([^)]*Level\s+(\d{1,2})\))/gim;
    let match;
    while ((match = regex.exec(markdown)) !== null) {
        const title = cleanCell(match[1] || match[2] || '');
        const lvl = Number(match[3] || match[4]);
        const norm = normalizeLookupName(title);
        if (norm && lvl >= 1 && lvl <= 20 && !featureLevels.has(norm)) {
            featureLevels.set(norm, lvl);
        }
    }
}

/**
 * Extracts featureName -> level (1..20) from AoN class/archetype markdown.
 */
export function parseAoNClassFeaturesFromMarkdown(markdown = '') {
    const featureLevels = new Map();
    if (!markdown || typeof markdown !== 'string') return featureLevels;

    extractFromTagTables(markdown, featureLevels);
    extractFromPipeTables(markdown, featureLevels);
    extractFromTitleTags(markdown, featureLevels);
    extractFromHeadingLevels(markdown, featureLevels);

    return featureLevels;
}