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
  if (!fields || typeof fields !== 'object') return;

  document.querySelectorAll('input[id], textarea[id], select[id]').forEach(el => {
    if (!isPlainField(el, engine)) return;

    const savedValue = el.id in fields ? fields[el.id] : '';

    if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = Boolean(savedValue);
    } else {
      el.value = savedValue ?? '';
    }
  });
}

function restoreEngineInputs(sources = {}) {
  document.querySelectorAll('[data-stat]').forEach(el => {
    if (el.closest('[data-no-save]')) return;

    const key = getEngineKey(el);
    if (!(key in sources)) return;

    if (el.tagName === 'PROF-CONTAINER') {
      el.rank = sources[key];
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = Boolean(sources[key]);
    } else {
      el.value = sources[key] ?? '';
    }
  });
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

export function buildSavePayload(engine, dynamicModules = {}, id = activeCharacterId, createdAt = null) {
  const modulesData = {};
  for (const [name, mod] of Object.entries(dynamicModules)) {
    if (typeof mod.serialize === 'function') {
      modulesData[name] = mod.serialize();
    }
  }

  const now = new Date().toISOString();

  return {
    version: SCHEMA_VERSION,
    id,
    createdAt: createdAt || now,
    updatedAt: now,
    sources: engine.exportSources(),
    fields: serializePlainFields(engine),
    modules: modulesData,
  };
}

export function applyLoadedSheet(data, engine, dynamicModules = {}) {
  if (!data) return;

  // 1. Recreate/reset dynamic rows first if modules support serialize/hydrate/reset
  for (const [name, mod] of Object.entries(dynamicModules)) {
    if (typeof mod.hydrate === 'function') {
      mod.hydrate(data.modules?.[name] ?? []);
    } else if (typeof mod.reset === 'function') {
      mod.reset();
    }
  }

  // Merge against defaultSnapshot so missing keys cleanly revert to defaults
  const mergedFields = {
    ...(defaultSnapshot?.fields ?? {}),
    ...(data.fields ?? {}),
  };

  const mergedSources = {
    ...(defaultSnapshot?.sources ?? {}),
    ...(data.sources ?? {}),
  };

  // 2. Restore DOM inputs
  restorePlainFields(mergedFields, engine);
  restoreEngineInputs(mergedSources);

  // 3. Push values into calculation engine and recalculate everything
  engine.loadSources(mergedSources);
}

export function saveSheetNow(engine, dynamicModules = {}) {
  clearTimeout(saveTimer);
  saveTimer = null;

  if (!activeCharacterId) return;

  try {
    const index = readIndex();
    const existingIdx = index.characters.findIndex(c => c.id === activeCharacterId);
    const existingMeta = existingIdx >= 0 ? index.characters[existingIdx] : {};

    const payload = buildSavePayload(
      engine,
      dynamicModules,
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

export function scheduleSave(engine, dynamicModules = {}, delayMs = 300) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveSheetNow(engine, dynamicModules);
  }, delayMs);
}

/**
 * Call once on DOMContentLoaded after all modules have registered their nodes.
 */
export function initStorage(engine, dynamicModules = {}) {
  // Capture pristine initial state before loading any character
  defaultSnapshot = buildSavePayload(engine, dynamicModules, null);

  const index = readIndex();

  if (index.characters.length === 0) {
    createCharacter(engine, dynamicModules);
    return getCharacterState();
  }

  const targetId =
    index.characters.some(c => c.id === index.activeId)
      ? index.activeId
      : index.characters[0].id;

  const data = readCharacterData(targetId);
  if (data) {
    activeCharacterId = targetId;
    applyLoadedSheet(data, engine, dynamicModules);

    if (index.activeId !== targetId) {
      index.activeId = targetId;
      writeIndex(index);
    } else {
      notifyCharacterUpdated(index);
    }
  } else {
    // Fallback if index pointed to missing data
    createCharacter(engine, dynamicModules);
  }

  return getCharacterState();
}

export function createCharacter(engine, dynamicModules = {}, initialFields = {}) {
  // Flush pending edits on the current character before switching away
  if (activeCharacterId) {
    saveSheetNow(engine, dynamicModules);
  }

  clearTimeout(saveTimer);
  saveTimer = null;

  const newId = generateId();
  const now = new Date().toISOString();

  const blankSheet = {
    version: SCHEMA_VERSION,
    id: newId,
    createdAt: now,
    updatedAt: now,
    sources: { ...(defaultSnapshot?.sources ?? {}) },
    fields: { ...(defaultSnapshot?.fields ?? {}), ...initialFields },
    modules: structuredClone(defaultSnapshot?.modules ?? {}),
  };

  activeCharacterId = newId;
  applyLoadedSheet(blankSheet, engine, dynamicModules);

  writeCharacterData(newId, blankSheet);

  const index = readIndex();
  index.activeId = newId;
  index.characters.push(extractMetadata(blankSheet));
  writeIndex(index);

  return newId;
}

export function switchCharacter(characterId, engine, dynamicModules = {}) {
  if (!characterId || characterId === activeCharacterId) return false;

  // Flush current character edits first
  if (activeCharacterId) {
    saveSheetNow(engine, dynamicModules);
  }

  const data = readCharacterData(characterId);
  if (!data) {
    console.warn(`Character ${characterId} not found in storage.`);
    return false;
  }

  clearTimeout(saveTimer);
  saveTimer = null;

  activeCharacterId = characterId;
  applyLoadedSheet(data, engine, dynamicModules);

  const index = readIndex();
  index.activeId = characterId;
  writeIndex(index);

  return true;
}

export function duplicateActiveCharacter(engine, dynamicModules = {}) {
  if (!activeCharacterId) return null;

  saveSheetNow(engine, dynamicModules);
  const current = readCharacterData(activeCharacterId);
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

  activeCharacterId = newId;
  applyLoadedSheet(copy, engine, dynamicModules);
  writeCharacterData(newId, copy);

  const index = readIndex();
  index.activeId = newId;
  index.characters.push(extractMetadata(copy));
  writeIndex(index);

  return newId;
}

export function deleteCharacter(characterId, engine, dynamicModules = {}) {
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
      index.activeId = nextId;
      writeIndex(index);

      const nextData = readCharacterData(nextId);
      if (nextData) {
        activeCharacterId = nextId;
        applyLoadedSheet(nextData, engine, dynamicModules);
        document.dispatchEvent(new CustomEvent('characters-updated', {
          detail: { activeId: activeCharacterId, characters: index.characters },
        }));
      } else {
        createCharacter(engine, dynamicModules);
      }
    } else {
      index.activeId = null;
      writeIndex(index);
      createCharacter(engine, dynamicModules);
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

export function exportSheetToFile(engine, dynamicModules = {}) {
  const payload = buildSavePayload(engine, dynamicModules);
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

export async function importSheetFromFile(file, engine, dynamicModules = {}) {
  const text = await file.text();
  const imported = JSON.parse(text);

  // Flush current character before importing into a new character slot
  if (activeCharacterId) {
    saveSheetNow(engine, dynamicModules);
  }

  const newId = generateId();
  const now = new Date().toISOString();

  const payload = {
    version: SCHEMA_VERSION,
    id: newId,
    createdAt: now,
    updatedAt: now,
    sources: imported.sources || {},
    fields: imported.fields || {},
    modules: imported.modules || {},
  };

  activeCharacterId = newId;
  applyLoadedSheet(payload, engine, dynamicModules);
  writeCharacterData(newId, payload);

  const index = readIndex();
  index.activeId = newId;
  index.characters.push(extractMetadata(payload));
  writeIndex(index);

  return newId;
}