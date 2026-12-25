import { supabase } from '../../../config/supabase';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 50;
const responseCache = new Map();

/**
 * Maps Leaflet zoom level to database aggregation hierarchy level.
 * Note: `district` is omitted because `public.jobs` does not store a verified district column;
 * migration 032 documents adding a verified nullable `district` column if required later.
 */
export function getAggregationLevelForZoom(zoom) {
  const z = Number(zoom);
  if (!Number.isFinite(z) || z <= 3) return 'country';
  if (z <= 5) return 'state';
  if (z <= 8) return 'city';
  if (z <= 11) return 'locality';
  return 'jobs';
}

export function getNextZoomForLevel(level) {
  switch (level) {
    case 'country':
      return 5;
    case 'state':
      return 7;
    case 'city':
      return 10;
    case 'locality':
      return 13;
    default:
      return 13;
  }
}

export function clearWorldwideMapCache() {
  responseCache.clear();
}

function buildCacheKey({ level, minLat, minLng, maxLat, maxLng, filters, limit }) {
  const round = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(level === 'country' ? 0 : 1) : '0');
  return JSON.stringify({
    level,
    b: level === 'country' ? 'world' : [round(minLat), round(minLng), round(maxLat), round(maxLng)],
    f: filters || {},
    limit,
  });
}

function normalizeRpcFilters(filters = {}) {
  return {
    q: filters.q || '',
    categoryId: filters.categoryId || '',
    countryCode: filters.countryCode || '',
    stateRegion: filters.stateRegion || '',
    city: filters.city || '',
    locality: filters.locality || '',
    employmentType: filters.employmentType || '',
    workMode: filters.workMode || '',
    remoteScope: filters.remoteScope || '',
    currencyCode: filters.targetCurrency || filters.currencyCode || '',
    paymentFrequency: filters.paymentFrequency || '',
    salaryMin: filters.salaryMin || '',
    salaryMax: filters.salaryMax || '',
    disclosedSalaryOnly: Boolean(filters.disclosedSalaryOnly),
    urgentOnly: Boolean(filters.urgentOnly),
    datePosted: filters.datePosted || '',
    experience: filters.experience || '',
    qualification: filters.qualification || '',
    shift: filters.shift || '',
    discovery: filters.discovery || '',
  };
}

/**
 * Calls `public.get_worldwide_job_map` for accurate, bounded database-side aggregation.
 * Never fabricates counts or falls back silently to paginated page-1 counts.
 */
export async function fetchWorldwideJobMap({
  level = 'country',
  bounds = { minLat: -90, minLng: -180, maxLat: 90, maxLng: 180 },
  filters = {},
  limit = 150,
} = {}) {
  const safeFilters = normalizeRpcFilters(filters);
  const cacheKey = buildCacheKey({
    level,
    minLat: bounds.minLat,
    minLng: bounds.minLng,
    maxLat: bounds.maxLat,
    maxLng: bounds.maxLng,
    filters: safeFilters,
    limit,
  });

  const cached = responseCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { ...cached.data, fromCache: true };
  }

  const { data, error } = await supabase.rpc('get_worldwide_job_map', {
    p_level: level,
    p_min_lat: bounds.minLat,
    p_min_lng: bounds.minLng,
    p_max_lat: bounds.maxLat,
    p_max_lng: bounds.maxLng,
    p_filters: safeFilters,
    p_limit: limit,
  });

  if (error) {
    if (/get_worldwide_job_map|schema cache|42883/i.test(`${error.message || ''} ${error.code || ''}`)) {
      const migrationErr = new Error(
        'Worldwide map aggregation requires Supabase migration 032_worldwide_job_map_aggregation.sql. Apply it to enable accurate global counts.'
      );
      migrationErr.code = 'MIGRATION_032_REQUIRED';
      throw migrationErr;
    }
    throw error;
  }

  const payload = {
    level: data?.level || level,
    totalJobs: Number(data?.total_jobs) || 0,
    totalInView: Number(data?.total_in_view) || 0,
    nonMappableJobs: Number(data?.non_mappable_jobs) || 0,
    unlocatedMatchingRegion: Number(data?.unlocated_matching_region) || 0,
    remoteJobs: Number(data?.remote_jobs) || 0,
    totalBuckets: Number(data?.total_buckets) || 0,
    returnedBuckets: Number(data?.returned_buckets) || 0,
    truncatedBuckets: Number(data?.truncated_buckets) || 0,
    totalStreetJobs: Number(data?.total_street_jobs) || 0,
    returnedStreetJobs: Number(data?.returned_street_jobs) || 0,
    truncatedStreetJobs: Number(data?.truncated_street_jobs) || 0,
    truncated: Boolean(data?.truncated),
    districtAvailable: Boolean(data?.district_available),
    remoteScopeNote: data?.remote_scope_note || null,
    buckets: Array.isArray(data?.buckets) ? data.buckets : [],
    jobs: Array.isArray(data?.jobs) ? data.jobs : [],
    fromCache: false,
  };

  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    responseCache.delete(oldestKey);
  }
  responseCache.set(cacheKey, { at: Date.now(), data: payload });

  return payload;
}
