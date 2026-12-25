const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function cleanOptionalText(value, maxLength = 2000) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function cleanRequiredText(value, fieldName, { minLength = 1, maxLength = 2000 } = {}) {
  if (typeof value !== 'string') {
    return { error: `${fieldName} must be a text string.` };
  }
  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    return { error: `${fieldName} is required (minimum ${minLength} character${minLength === 1 ? '' : 's'}).` };
  }
  if (trimmed.length > maxLength) {
    return { error: `${fieldName} exceeds maximum length of ${maxLength} characters.` };
  }
  return { value: trimmed };
}

function clampPagination(rawPage, rawPageSize, maxPageSize = 50) {
  const page = Math.max(1, Number.parseInt(rawPage, 10) || 1);
  const pageSize = Math.min(
    maxPageSize,
    Math.max(1, Number.parseInt(rawPageSize, 10) || 20)
  );
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to };
}

const SUPPORTED_AI_LANGUAGES = new Map([
  ['en', 'English'],
  ['te', 'Telugu'],
  ['hi', 'Hindi'],
  ['ta', 'Tamil'],
  ['kn', 'Kannada'],
  ['ml', 'Malayalam'],
]);

function sanitizeLanguageTag(raw) {
  if (typeof raw !== 'string') return 'en';
  const base = raw.trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_AI_LANGUAGES.has(base) ? base : 'en';
}

function getLanguageDisplayName(tag) {
  return SUPPORTED_AI_LANGUAGES.get(sanitizeLanguageTag(tag)) || 'English';
}

function sanitizeStringArray(arr, { maxItems = 25, maxItemLength = 80 } = {}) {
  if (!Array.isArray(arr)) return [];
  const cleaned = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const val = item.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxItemLength);
    if (val) cleaned.push(val);
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

function sanitizeAllowListedFields(source, allowedKeys = [], maxLength = 800) {
  const result = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return result;
  }
  for (const key of allowedKeys) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const val = source[key];
    if (typeof val === 'string') {
      const trimmed = val.trim().slice(0, maxLength);
      if (trimmed) result[key] = trimmed;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      result[key] = val;
    } else if (typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
}

module.exports = {
  isValidUuid,
  cleanOptionalText,
  cleanRequiredText,
  clampPagination,
  sanitizeLanguageTag,
  getLanguageDisplayName,
  sanitizeStringArray,
  sanitizeAllowListedFields,
};
