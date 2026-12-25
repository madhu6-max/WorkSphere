/**
 * Account-scoped, browser-local recent search history utility.
 *
 * Storage scope: Stored strictly in browser `localStorage` under
 * `worksphere_recent_searches_v1:<userId>`. Not synchronized across devices
 * and never alters `public.saved_searches` alerts or subscriptions.
 *
 * Privacy: Stores only normalized keyword (`q`) and text location (`location`)
 * plus a timestamp — never GPS coordinates, emails, tokens, or personal data.
 */

export const MAX_RECENT_SEARCHES = 20;
export const RECENT_SEARCH_STORAGE_PREFIX = 'worksphere_recent_searches_v1:';

function getDefaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors (private browsing / restricted context)
  }
  return null;
}

export function getRecentSearchStorageKey(userId) {
  if (!userId || typeof userId !== 'string') return '';
  const safeId = userId.trim();
  if (!safeId) return '';
  return `${RECENT_SEARCH_STORAGE_PREFIX}${safeId}`;
}

export function normalizeSearchTerm(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}

function buildEntryIdentity(q, location) {
  return `${q.toLowerCase()}\u0000${location.toLowerCase()}`;
}

function sanitizeEntries(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const clean = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const q = normalizeSearchTerm(item.q);
    const location = normalizeSearchTerm(item.location);
    if (!q && !location) continue;
    const key = buildEntryIdentity(q, location);
    if (seen.has(key)) continue;
    seen.add(key);

    clean.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `${q.toLowerCase()}|${location.toLowerCase()}`,
      q,
      location,
      timestamp: typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) ? item.timestamp : Date.now(),
    });
    if (clean.length >= MAX_RECENT_SEARCHES) break;
  }

  return clean;
}

function writeEntries(userId, entries, storage) {
  const key = getRecentSearchStorageKey(userId);
  const store = storage || getDefaultStorage();
  if (!key || !store) return entries;
  try {
    if (entries.length === 0) {
      store.removeItem(key);
    } else {
      store.setItem(key, JSON.stringify(entries));
    }
  } catch {
    // Ignore quota or serialization errors safely
  }
  return entries;
}

export function loadRecentSearches(userId, storage) {
  const key = getRecentSearchStorageKey(userId);
  const store = storage || getDefaultStorage();
  if (!key || !store) return [];

  try {
    const raw = store.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeEntries(parsed);
  } catch {
    return [];
  }
}

export function recordRecentSearch(userId, { q = '', location = '' } = {}, storage) {
  const cleanQ = normalizeSearchTerm(q);
  const cleanLocation = normalizeSearchTerm(location);
  const key = getRecentSearchStorageKey(userId);

  if (!key || (!cleanQ && !cleanLocation)) {
    return loadRecentSearches(userId, storage);
  }

  const existing = loadRecentSearches(userId, storage);
  const identity = buildEntryIdentity(cleanQ, cleanLocation);
  const deduped = existing.filter(
    (entry) => buildEntryIdentity(entry.q, entry.location) !== identity
  );

  const nextEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    q: cleanQ,
    location: cleanLocation,
    timestamp: Date.now(),
  };

  const next = [nextEntry, ...deduped].slice(0, MAX_RECENT_SEARCHES);
  return writeEntries(userId, next, storage);
}

export function removeRecentSearch(userId, entryId, storage) {
  if (!getRecentSearchStorageKey(userId) || !entryId) {
    return loadRecentSearches(userId, storage);
  }
  const existing = loadRecentSearches(userId, storage);
  const next = existing.filter((entry) => entry.id !== entryId);
  return writeEntries(userId, next, storage);
}

export function clearRecentSearches(userId, storage) {
  const key = getRecentSearchStorageKey(userId);
  const store = storage || getDefaultStorage();
  if (key && store) {
    try {
      store.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
  return [];
}

export function filterRecentSearches(entries, inputText = '') {
  if (!Array.isArray(entries)) return [];
  const term = normalizeSearchTerm(inputText).toLowerCase();
  if (!term) return entries;
  return entries.filter(
    (entry) =>
      entry.q.toLowerCase().includes(term) ||
      entry.location.toLowerCase().includes(term)
  );
}
