import { convertPathbuilderToSheet } from './pathbuilder-importer.js';

const INDEX_STORAGE_KEY = 'pf2e_characters_index_v1';
const CHAR_KEY_PREFIX = 'pf2e_character_';
const SCHEMA_VERSION = 1;

const IGNORED_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'image', 'file']);
const BASE_TITLE = document.title;

let saveTimer = null;
let activeCharacterId = null;
let defaultSnapshot = null;

function charKey(id) {
  return `${CHAR_KEY_PREFIX}${id}`;
}

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `char_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeScalar(value, defaultValue) {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value === 'object' || typeof value === 'function') return defaultValue;

  if (typeof defaultValue === 'boolean') {
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'false' || normalized === '0' || normalized === '') return false;
      if (normalized === 'true' || normalized === '1') return true;
    }
    return Boolean(value);
  }

  return value;
}

function getEngineKey(el) {
  const { stat, calc } = el.dataset;

  if (el.tagName === 'PROF-CONTAINER') {
    const baseId = el.id || el.componentId || stat;
    return baseId.endsWith('-rank') ? baseId : `${baseId}-rank`;
  }

  return stat ? (calc && calc !== 'attr' ? el.id : stat) : el.id;
}

function isPlainField(el, engine) {
  if (el.tagName === 'INPUT' && IGNORED_INPUT_TYPES.has(el.type)) return false;
  if (el.closest('[data-no-save]')) return false;

  const key = getEngineKey(el);
  return !engine.nodes.has(key);
}

function serializePlainFields(engine) {
  const fields = {};

  document.querySelectorAll('input[id], textarea[id], select[id]').forEach(el => {
    if (!isPlainField(el, engine)) return;
    fields[el.id] = (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value;
  });

  return fields;
}

function restorePlainFields(fields = {}, engine) {
  if (!isPlainObject(fields)) return;

  document.querySelectorAll('input[id], textarea[id], select[id]').forEach(el => {
    if (!isPlainField(el, engine)) return;

    const savedValue = Object.hasOwn(fields, el.id) ? fields[el.id] : '';

    if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = sanitizeScalar(savedValue, false);
    } else {
      el.value = savedValue ?? '';
    }
  });
}

function restoreEngineInputs(sources = {}) {
  if (!isPlainObject(sources)) return;

  document.querySelectorAll('[data-stat]').forEach(el => {
    if (el.closest('[data-no-save]')) return;

    const key = getEngineKey(el);
    if (!Object.hasOwn(sources, key)) return;

    if (el.tagName === 'PROF-CONTAINER') {
      el.rank = sources[key];
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = sanitizeScalar(sources[key], false);
    } else {
      el.value = sources[key] ?? '';
    }
  });
}

function migrateLegacySpellFields(rawFields) {
  let col1Max = 0;
  const col1Regex = /^spell-col1-(\d+)-(name|actions|rank|prep)$/;
  const col2Regex = /^spell-col2-(\d+)-(name|actions|rank|prep)$/;

  for (const key of Object.keys(rawFields)) {
    const match = col1Regex.exec(key);
    if (match) {
      col1Max = Math.max(col1Max, Number(match[1]));
    }
  }

  if (col1Max === 0 && !Object.keys(rawFields).some(k => col2Regex.test(k))) {
    return rawFields;
  }

  const migrated = { ...rawFields };
  for (const [key, value] of Object.entries(rawFields)) {
    const m1 = col1Regex.exec(key);
    if (m1) {
      const targetKey = `spell-${Number(m1[1])}-${m1[2]}`;
      if (!Object.hasOwn(migrated, targetKey) || migrated[targetKey] === '') {
        migrated[targetKey] = value;
      }
      continue;
    }

    const m2 = col2Regex.exec(key);
    if (m2) {
      const targetKey = `spell-${col1Max + Number(m2[1])}-${m2[2]}`;
      if (!Object.hasOwn(migrated, targetKey) || migrated[targetKey] === '') {
        migrated[targetKey] = value;
      }
    }
  }

  return migrated;
}

function normalizeSheetPayload(rawData, { id = null, preserveTimestamps = true } = {}) {
  const safeData = isPlainObject(rawData) ? rawData : {};
  const rawSources = isPlainObject(safeData.sources) ? safeData.sources : {};
  const rawFields = isPlainObject(safeData.fields) ? safeData.fields : {};
  const effectiveFields = migrateLegacySpellFields(rawFields);

  const defaultSources = defaultSnapshot?.sources ?? {};
  const defaultFields = defaultSnapshot?.fields ?? {};

  const report = {
    migratedToSources: [],
    migratedToFields: [],
    addedSourceDefaults: [],
    addedFieldDefaults: [],
    droppedSources: [],
    droppedFields: [],
    sanitizedValues: [],
    removedModules: 'modules' in safeData,
  };

  const cleanSources = {};
  for (const [key, defaultValue] of Object.entries(defaultSources)) {
    let candidate;
    if (Object.hasOwn(rawSources, key) && rawSources[key] !== undefined) {
      candidate = rawSources[key];
    } else if (Object.hasOwn(rawFields, key) && rawFields[key] !== undefined) {
      // Migrate key that moved from fields -> sources
      candidate = rawFields[key];
      report.migratedToSources.push(key);
    } else {
      candidate = defaultValue;
      report.addedSourceDefaults.push(key);
    }

    const sanitized = sanitizeScalar(candidate, defaultValue);
    if (sanitized !== candidate && candidate !== defaultValue) {
      report.sanitizedValues.push({ bucket: 'sources', key, from: candidate, to: sanitized });
    }
    cleanSources[key] = sanitized;
  }

  const cleanFields = {};
  for (const [key, defaultValue] of Object.entries(defaultFields)) {
    let candidate;
    if (Object.hasOwn(effectiveFields, key) && effectiveFields[key] !== undefined) {
      candidate = effectiveFields[key];
    } else if (Object.hasOwn(rawSources, key) && rawSources[key] !== undefined) {
      // Migrate key that moved from sources -> fields
      candidate = rawSources[key];
      report.migratedToFields.push(key);
    } else {
      candidate = defaultValue;
      report.addedFieldDefaults.push(key);
    }

    const sanitized = sanitizeScalar(candidate, defaultValue);
    if (sanitized !== candidate && candidate !== defaultValue) {
      report.sanitizedValues.push({ bucket: 'fields', key, from: candidate, to: sanitized });
    }
    cleanFields[key] = sanitized;
  }

  for (const key of Object.keys(rawSources)) {
    if (!Object.hasOwn(defaultSources, key) && !Object.hasOwn(defaultFields, key)) {
      report.droppedSources.push(key);
    } else if (Object.hasOwn(defaultFields, key) && Object.hasOwn(rawFields, key) && rawFields[key] !== undefined) {
      report.droppedSources.push(`${key} (duplicate; kept fields value)`);
    }
  }

  for (const key of Object.keys(rawFields)) {
    if (!Object.hasOwn(defaultFields, key) && !Object.hasOwn(defaultSources, key)) {
      report.droppedFields.push(key);
    } else if (Object.hasOwn(defaultSources, key) && Object.hasOwn(rawSources, key) && rawSources[key] !== undefined) {
      report.droppedFields.push(`${key} (duplicate; kept sources value)`);
    }
  }

  const now = new Date().toISOString();
  const createdAt = (preserveTimestamps && typeof safeData.createdAt === 'string' && safeData.createdAt)
    ? safeData.createdAt
    : now;
  const updatedAt = (preserveTimestamps && typeof safeData.updatedAt === 'string' && safeData.updatedAt)
    ? safeData.updatedAt
    : now;

  const payload = {
    version: SCHEMA_VERSION,
    id: id ?? safeData.id ?? null,
    createdAt,
    updatedAt,
    sources: cleanSources,
    fields: cleanFields,
  };

  return { payload, report };
}

function hasReportChanges(report) {
  return (
    report.migratedToSources.length > 0 ||
    report.migratedToFields.length > 0 ||
    report.addedSourceDefaults.length > 0 ||
    report.addedFieldDefaults.length > 0 ||
    report.droppedSources.length > 0 ||
    report.droppedFields.length > 0 ||
    report.sanitizedValues.length > 0 ||
    report.removedModules
  );
}

function logMigrationReport(sourceLabel, name, id, report) {
  console.groupCollapsed(`[Storage Update] Migrated/cleaned "${name}" (${id}) via ${sourceLabel}`);

  if (report.migratedToSources.length > 0) {
    console.log('Moved fields -> sources:', report.migratedToSources);
  }
  if (report.migratedToFields.length > 0) {
    console.log('Moved sources -> fields:', report.migratedToFields);
  }
  if (report.droppedSources.length > 0) {
    console.warn('Dropped invalid/obsolete keys from sources:', report.droppedSources);
  }
  if (report.droppedFields.length > 0) {
    console.warn('Dropped invalid/obsolete keys from fields:', report.droppedFields);
  }
  if (report.addedSourceDefaults.length > 0) {
    console.log('Backfilled missing source defaults:', report.addedSourceDefaults);
  }
  if (report.addedFieldDefaults.length > 0) {
    console.log('Backfilled missing field defaults:', report.addedFieldDefaults);
  }
  if (report.sanitizedValues.length > 0) {
    console.log('Sanitized malformed values:', report.sanitizedValues);
  }
  if (report.removedModules) {
    console.log('Removed legacy "modules" property');
  }
  if (!hasReportChanges(report)) {
    console.log('Normalized top-level envelope metadata (version/id/timestamps).');
  }

  console.groupEnd();
}

function needsStorageRewrite(rawData, normalized) {
  if (!isPlainObject(rawData)) return true;
  if (rawData.version !== normalized.version) return true;
  if (rawData.id !== normalized.id) return true;
  if ('modules' in rawData) return true;
  if (!isPlainObject(rawData.sources) || !isPlainObject(rawData.fields)) return true;

  const rawSourceKeys = Object.keys(rawData.sources);
  const normSourceKeys = Object.keys(normalized.sources);
  if (rawSourceKeys.length !== normSourceKeys.length) return true;
  for (const key of normSourceKeys) {
    if (!Object.hasOwn(rawData.sources, key) || rawData.sources[key] !== normalized.sources[key]) {
      return true;
    }
  }

  const rawFieldKeys = Object.keys(rawData.fields);
  const normFieldKeys = Object.keys(normalized.fields);
  if (rawFieldKeys.length !== normFieldKeys.length) return true;
  for (const key of normFieldKeys) {
    if (!Object.hasOwn(rawData.fields, key) || rawData.fields[key] !== normalized.fields[key]) {
      return true;
    }
  }

  return false;
}

function validateImportedSheet(imported) {
  if (!isPlainObject(imported)) {
    throw new Error('Invalid character sheet file: expected a JSON object.');
  }
  if (imported.sources !== undefined && !isPlainObject(imported.sources)) {
    throw new Error('Invalid character sheet file: "sources" must be an object.');
  }
  if (imported.fields !== undefined && !isPlainObject(imported.fields)) {
    throw new Error('Invalid character sheet file: "fields" must be an object.');
  }
  if (!isPlainObject(imported.sources) && !isPlainObject(imported.fields)) {
    throw new Error('Invalid character sheet file: missing "sources" and "fields" data.');
  }
}

function extractMetadata(payload, existingMeta = {}) {
  const fields = payload.fields || {};
  const sources = payload.sources || {};

  const rawName = fields['character-name'] ?? '';
  const name = String(rawName).trim() || 'Unnamed Character';
  const level = Number(sources.level) || 1;

  return {
    id: payload.id,
    name,
    level,
    createdAt: payload.createdAt || existingMeta.createdAt || payload.updatedAt,
    updatedAt: payload.updatedAt,
  };
}

function readIndex() {
  try {
    const raw = localStorage.getItem(INDEX_STORAGE_KEY);
    if (!raw) {
      return { version: SCHEMA_VERSION, activeId: null, characters: [] };
    }
    const parsed = JSON.parse(raw);
    return {
      version: parsed.version ?? SCHEMA_VERSION,
      activeId: parsed.activeId ?? null,
      characters: Array.isArray(parsed.characters) ? parsed.characters : [],
    };
  } catch (err) {
    console.error('Failed to read character index:', err);
    return { version: SCHEMA_VERSION, activeId: null, characters: [] };
  }
}

function writeIndex(index) {
  localStorage.setItem(INDEX_STORAGE_KEY, JSON.stringify(index));
  notifyCharacterUpdated(index);
}

function readCharacterData(id) {
  try {
    const raw = localStorage.getItem(charKey(id));
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.error(`Failed to load character ${id}:`, err);
    return null;
  }
}

function writeCharacterData(id, payload) {
  localStorage.setItem(charKey(id), JSON.stringify(payload));
}

function loadAndCleanCharacter(id, sourceLabel = 'load') {
  const raw = readCharacterData(id);
  if (!raw) return null;

  const { payload, report } = normalizeSheetPayload(raw, {
    id,
    preserveTimestamps: true,
  });

  if (needsStorageRewrite(raw, payload)) {
    const meta = extractMetadata(payload);
    logMigrationReport(sourceLabel, meta.name, id, report);
    writeCharacterData(id, payload);
  }

  return payload;
}

function updateTitle(characters, activeId) {
  const active = characters.find(c => c.id === activeId);
  if (!active) {
    document.title = BASE_TITLE;
    return;
  }

  document.title = `${active.name} (Lv. ${active.level})`;
}

function notifyCharacterUpdated(index) {
  updateTitle(index.characters, activeCharacterId);

  document.dispatchEvent(new CustomEvent('characters-updated', {
    detail: {
      activeId: activeCharacterId,
      characters: index.characters,
    },
  }));
}

export function buildSavePayload(engine, id = activeCharacterId, createdAt = null) {
  const now = new Date().toISOString();

  return {
    version: SCHEMA_VERSION,
    id,
    createdAt: createdAt || now,
    updatedAt: now,
    sources: engine.exportSources(),
    fields: serializePlainFields(engine),
  };
}

export function applyLoadedSheet(data, engine) {
  if (!data) return;

  if (document.activeElement instanceof HTMLElement && !document.activeElement.closest('[data-no-save]')) {
    document.activeElement.blur();
  }

  const { payload } = normalizeSheetPayload(data, {
    id: data.id ?? null,
    preserveTimestamps: true,
  });

  // 1. Restore DOM inputs
  restorePlainFields(payload.fields, engine);
  restoreEngineInputs(payload.sources);

  // 2. Push strictly validated values into calculation engine and recalculate everything
  engine.loadSources(payload.sources);
}

export function saveSheetNow(engine) {
  clearTimeout(saveTimer);
  saveTimer = null;

  if (!activeCharacterId) return;

  try {
    const index = readIndex();
    const existingIdx = index.characters.findIndex(c => c.id === activeCharacterId);
    const existingMeta = existingIdx >= 0 ? index.characters[existingIdx] : {};

    const payload = buildSavePayload(
      engine,
      activeCharacterId,
      existingMeta.createdAt
    );

    writeCharacterData(activeCharacterId, payload);

    const nextMeta = extractMetadata(payload, existingMeta);
    if (existingIdx >= 0) {
      index.characters[existingIdx] = nextMeta;
    } else {
      index.characters.push(nextMeta);
    }

    index.activeId = activeCharacterId;
    writeIndex(index);
  } catch (err) {
    console.error('Failed to save character sheet:', err);
  }
}

export function scheduleSave(engine, delayMs = 300) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveSheetNow(engine);
  }, delayMs);
}

/**
 * Call once on DOMContentLoaded after all modules have registered their nodes.
 */
export function initStorage(engine) {
  // Capture pristine initial state before loading any character
  defaultSnapshot = buildSavePayload(engine, null);

  const index = readIndex();

  if (index.characters.length === 0) {
    console.log('[Storage Update] No existing characters found; creating initial character.');
    createCharacter(engine);
    return getCharacterState();
  }

  // Migrate and clean every stored character on startup
  let indexChanged = false;
  let migratedCount = 0;

  index.characters = index.characters.map(meta => {
    const raw = readCharacterData(meta.id);
    if (!raw) return meta;

    const { payload: cleaned, report } = normalizeSheetPayload(raw, {
      id: meta.id,
      preserveTimestamps: true,
    });

    const nextMeta = extractMetadata(cleaned, meta);

    if (needsStorageRewrite(raw, cleaned)) {
      migratedCount++;
      logMigrationReport('initStorage', nextMeta.name, meta.id, report);
      writeCharacterData(meta.id, cleaned);
    }

    if (
      nextMeta.name !== meta.name ||
      nextMeta.level !== meta.level ||
      nextMeta.createdAt !== meta.createdAt ||
      nextMeta.updatedAt !== meta.updatedAt
    ) {
      indexChanged = true;
    }
    return nextMeta;
  });

  console.log(
    `[Storage Update] Checked ${index.characters.length} stored character(s): ${migratedCount} migrated/cleaned, ${index.characters.length - migratedCount} already clean.`
  );

  const targetId =
    index.characters.some(c => c.id === index.activeId)
      ? index.activeId
      : index.characters[0].id;

  const data = loadAndCleanCharacter(targetId, 'initStorage');
  if (data) {
    activeCharacterId = targetId;
    applyLoadedSheet(data, engine);

    if (indexChanged || index.activeId !== targetId) {
      index.activeId = targetId;
      writeIndex(index);
    } else {
      notifyCharacterUpdated(index);
    }
  } else {
    // Fallback if index pointed to missing data
    createCharacter(engine);
  }

  return getCharacterState();
}

export function createCharacter(engine, initialFields = {}) {
  // Flush pending edits on the current character before switching away
  if (activeCharacterId) {
    saveSheetNow(engine);
  }

  clearTimeout(saveTimer);
  saveTimer = null;

  const newId = generateId();
  const now = new Date().toISOString();

  const { payload: blankSheet } = normalizeSheetPayload(
    {
      version: SCHEMA_VERSION,
      id: newId,
      createdAt: now,
      updatedAt: now,
      sources: {},
      fields: isPlainObject(initialFields) ? initialFields : {},
    },
    { id: newId, preserveTimestamps: true }
  );

  activeCharacterId = newId;
  applyLoadedSheet(blankSheet, engine);
  writeCharacterData(newId, blankSheet);

  const index = readIndex();
  index.activeId = newId;
  index.characters.push(extractMetadata(blankSheet));
  writeIndex(index);

  return newId;
}

export function switchCharacter(characterId, engine) {
  if (!characterId || characterId === activeCharacterId) return false;

  // Flush current character edits first
  if (activeCharacterId) {
    saveSheetNow(engine);
  }

  const data = loadAndCleanCharacter(characterId, 'switchCharacter');
  if (!data) {
    console.warn(`Character ${characterId} not found in storage.`);
    return false;
  }

  clearTimeout(saveTimer);
  saveTimer = null;

  activeCharacterId = characterId;
  applyLoadedSheet(data, engine);

  const index = readIndex();
  index.activeId = characterId;
  const idx = index.characters.findIndex(c => c.id === characterId);
  if (idx >= 0) {
    index.characters[idx] = extractMetadata(data, index.characters[idx]);
  }
  writeIndex(index);

  return true;
}

export function duplicateActiveCharacter(engine) {
  if (!activeCharacterId) return null;

  saveSheetNow(engine);
  const current = loadAndCleanCharacter(activeCharacterId, 'duplicateActiveCharacter');
  if (!current) return null;

  const newId = generateId();
  const now = new Date().toISOString();

  const copy = structuredClone(current);
  copy.id = newId;
  copy.createdAt = now;
  copy.updatedAt = now;

  if (copy.fields && 'character-name' in copy.fields && copy.fields['character-name']) {
    copy.fields['character-name'] = `${copy.fields['character-name']} (Copy)`;
  }

  const { payload: cleanCopy } = normalizeSheetPayload(copy, { id: newId, preserveTimestamps: true });

  activeCharacterId = newId;
  applyLoadedSheet(cleanCopy, engine);
  writeCharacterData(newId, cleanCopy);

  const index = readIndex();
  index.activeId = newId;
  index.characters.push(extractMetadata(cleanCopy));
  writeIndex(index);

  return newId;
}

export function deleteCharacter(characterId, engine) {
  if (!characterId) return;

  const deletingActive = characterId === activeCharacterId;
  if (deletingActive) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  localStorage.removeItem(charKey(characterId));

  const index = readIndex();
  index.characters = index.characters.filter(c => c.id !== characterId);

  if (deletingActive) {
    activeCharacterId = null;

    if (index.characters.length > 0) {
      const nextId = index.characters[0].id;
      const nextData = loadAndCleanCharacter(nextId, 'deleteCharacter');

      if (nextData) {
        activeCharacterId = nextId;
        applyLoadedSheet(nextData, engine);
        index.activeId = nextId;
        writeIndex(index);
      } else {
        writeIndex(index);
        createCharacter(engine);
      }
    } else {
      index.activeId = null;
      writeIndex(index);
      createCharacter(engine);
    }
  } else {
    writeIndex(index);
  }
}

export function getCharacterState() {
  const index = readIndex();
  return {
    activeId: activeCharacterId ?? index.activeId,
    characters: index.characters,
  };
}

export function exportSheetToFile(engine) {
  const payload = buildSavePayload(engine);
  const meta = extractMetadata(payload);
  const safeName = meta.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pf2e-character';

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importSheetFromFile(file, engine) {
  const text = await file.text();
  const imported = JSON.parse(text);

  validateImportedSheet(imported);

  // Flush current character only after the uploaded file passes validation
  if (activeCharacterId) {
    saveSheetNow(engine);
  }

  const newId = generateId();
  const { payload, report } = normalizeSheetPayload(imported, {
    id: newId,
    preserveTimestamps: false,
  });

  const meta = extractMetadata(payload);
  if (hasReportChanges(report)) {
    logMigrationReport(`import (${file.name})`, meta.name, newId, report);
  } else {
    console.log(`[Storage Update] Imported "${file.name}" as "${meta.name}" (${newId}) — schema already clean.`);
  }

  const previousId = activeCharacterId;
  try {
    applyLoadedSheet(payload, engine);
    activeCharacterId = newId;
    writeCharacterData(newId, payload);

    const index = readIndex();
    index.activeId = newId;
    index.characters.push(meta);
    writeIndex(index);

    return newId;
  } catch (err) {
    activeCharacterId = previousId;
    throw err;
  }
}

export async function importPathbuilderFromFile(file, engine) {
  const text = await file.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON file: could not parse file contents.');
  }

  // Convert before touching active character or storage
  const rawSheet = await convertPathbuilderToSheet(parsed);
  const warnings = Array.isArray(rawSheet?.warnings) ? rawSheet.warnings : [];

  if (activeCharacterId) {
    saveSheetNow(engine);
  }

  const newId = generateId();
  const { payload, report } = normalizeSheetPayload(rawSheet, {
    id: newId,
    preserveTimestamps: false,
  });

  const meta = extractMetadata(payload);
  if (hasReportChanges(report)) {
    logMigrationReport(`pathbuilder-import (${file.name})`, meta.name, newId, report);
  }

  const previousId = activeCharacterId;
  try {
    applyLoadedSheet(payload, engine);
    activeCharacterId = newId;
    writeCharacterData(newId, payload);

    const index = readIndex();
    index.activeId = newId;
    index.characters.push(meta);
    writeIndex(index);

    return { id: newId, warnings };
  } catch (err) {
    activeCharacterId = previousId;
    throw err;
  }
}