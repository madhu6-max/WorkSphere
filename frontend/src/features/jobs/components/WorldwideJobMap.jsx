import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Compass,
  Globe2,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useTheme } from '../../../shared/hooks/useTheme';
import {
  MAP_PROVIDERS,
  createHybridBaseLayerController,
} from '../../../shared/utils/hybridMapProvider';
import {
  formatEnumLabel,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { localizeCountryName } from '../../../shared/utils/referenceLocalization';
import { cn } from '../../../shared/utils/cn';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import {
  formatCompactJobCount,
  getCountryCentroid,
} from '../utils/countryCentroids';
import {
  fetchWorldwideJobMap,
  getAggregationLevelForZoom,
  getNextZoomForLevel,
} from '../services/worldwideMapService';
import { createJobsRealtimeSubscription } from '../services/jobsRealtimeService';

const WORLD_CENTER = [20, 10];
const WORLD_ZOOM = 2;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createAggregateIcon(L, count, level) {
  const label = formatCompactJobCount(count);
  const bg =
    level === 'country'
      ? '#0F2942'
      : level === 'state'
        ? '#0F4C9C'
        : level === 'city'
          ? '#0D9488'
          : '#0369A1';
  const size =
    label.length >= 4 ? 48 : count >= 1000 ? 44 : count >= 100 ? 40 : count >= 10 ? 36 : 32;

  return L.divIcon({
    className: 'ws-world-agg-pin',
    html: `<div style="min-width:${size}px;height:${size}px;padding:0 6px;border-radius:9999px;background:${bg};color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;font-family:Inter,sans-serif;font-size:12px;font-weight:700;white-space:nowrap;">
      ${escapeHtml(label)}
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function createJobPinIcon(L, isSelected = false) {
  const fill = isSelected ? '#0D9488' : '#0F4C9C';
  const size = isSelected ? 26 : 20;
  return L.divIcon({
    className: 'ws-world-job-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:2.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;">
      <span style="width:5px;height:5px;border-radius:9999px;background:#FFFFFF;"></span>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 4],
  });
}

function resolveBucketCoords(bucket) {
  const lat = Number(bucket.lat);
  const lng = Number(bucket.lng);
  if (bucket.lat != null && bucket.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng, isApproximateCentroid: false };
  }
  if (bucket.level === 'country' && bucket.country_code) {
    const centroid = getCountryCentroid(bucket.country_code);
    if (centroid) return { ...centroid, isApproximateCentroid: true };
  }
  return null;
}

/**
 * Worldwide Interactive Job Discovery Map rendered inside `/jobs` Map View.
 * Powered by `public.get_worldwide_job_map` (migration 032) for accurate
 * database-side hierarchical aggregation across the entire eligible dataset.
 */
export function WorldwideJobMap({
  filters = {},
  countriesCatalogue = [],
  savedJobIds = [],
  onToggleSaveJob,
  onSelectLocationFilter,
}) {
  const { t, language } = useLanguage();
  const { resolvedTheme } = useTheme();
  const navigate = useNavigate();

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const baseLayerCtrlRef = useRef(null);
  const markerLayerRef = useRef(null);
  const debounceRef = useRef(null);
  const generationRef = useRef(0);
  const onToggleSaveRef = useRef(onToggleSaveJob);
  const loadForCurrentViewRef = useRef(null);

  const [mapReady, setMapReady] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState('INITIAL');
  const [tileWarning, setTileWarning] = useState(false);
  const [activeProvider, setActiveProvider] = useState(MAP_PROVIDERS.OPENFREEMAP);
  const [bothProvidersFailed, setBothProvidersFailed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPanelCollapsed, setIsPanelCollapsed] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(WORLD_ZOOM);
  const [currentLevel, setCurrentLevel] = useState('country');
  const [selectedLabel, setSelectedLabel] = useState('');
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [mapData, setMapData] = useState({
    level: 'country',
    totalJobs: 0,
    totalInView: 0,
    nonMappableJobs: 0,
    unlocatedMatchingRegion: 0,
    remoteJobs: 0,
    totalBuckets: 0,
    returnedBuckets: 0,
    truncatedBuckets: 0,
    totalStreetJobs: 0,
    returnedStreetJobs: 0,
    truncatedStreetJobs: 0,
    truncated: false,
    districtAvailable: false,
    remoteScopeNote: null,
    buckets: [],
    jobs: [],
  });
  const [pendingArea, setPendingArea] = useState(false);

  const savedSet = useMemo(
    () => (savedJobIds instanceof Set ? savedJobIds : new Set(savedJobIds || [])),
    [savedJobIds]
  );

  useEffect(() => {
    onToggleSaveRef.current = onToggleSaveJob;
  }, [onToggleSaveJob]);

  const filtersSignature = useMemo(() => JSON.stringify(filters || {}), [filters]);

  const loadForCurrentView = useCallback(
    async ({ overrideBounds, overrideLevel, overrideFilters, silent = false } = {}) => {
      const map = mapRef.current;
      const zoom = map ? map.getZoom() : WORLD_ZOOM;
      const level = overrideLevel || getAggregationLevelForZoom(zoom);
      let bounds = overrideBounds || { minLat: -90, minLng: -180, maxLat: 90, maxLng: 180 };

      if (!overrideBounds && map && level !== 'country') {
        const b = map.getBounds();
        // Preserve raw unwrapped longitudes so PostgreSQL RPC handles IDL crossing accurately
        bounds = {
          minLat: Math.max(-90, b.getSouth()),
          minLng: b.getWest(),
          maxLat: Math.min(90, b.getNorth()),
          maxLng: b.getEast(),
        };
      }

      const gen = ++generationRef.current;
      if (!silent) setLoading(true);
      setError('');
      setMigrationMissing(false);
      setPendingArea(false);

      try {
        const data = await fetchWorldwideJobMap({
          level,
          bounds,
          filters: overrideFilters || filters,
          limit: 150,
        });
        if (gen !== generationRef.current) return;
        setCurrentLevel(data.level);
        setMapData(data);
      } catch (err) {
        if (gen !== generationRef.current) return;
        if (err?.code === 'MIGRATION_032_REQUIRED') {
          setMigrationMissing(true);
        }
        setError(err?.message || t('worldMap.loadError', 'Unable to load worldwide job map data.'));
      } finally {
        if (gen === generationRef.current) setLoading(false);
      }
    },
    [filters, t]
  );

  // Initialize Leaflet + Hybrid OpenFreeMap (primary) / Geoapify (fallback) world map once
  useEffect(() => {
    if (!containerRef.current) return undefined;
    let cancelled = false;
    let resizeObserver;

    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([leafletMod]) => {
        if (cancelled || !containerRef.current) return;
        const L = leafletMod.default || leafletMod;
        leafletRef.current = L;

        const map = L.map(containerRef.current, {
          center: WORLD_CENTER,
          zoom: WORLD_ZOOM,
          minZoom: 2,
          maxZoom: 18,
          worldCopyJump: true,
          zoomControl: true,
          scrollWheelZoom: true,
        });

        const baseCtrl = createHybridBaseLayerController({
          L,
          map,
          initialTheme: resolvedTheme,
          onProviderChange: (provider) => {
            if (cancelled) return;
            setActiveProvider(provider);
            if (provider !== MAP_PROVIDERS.NONE) {
              setBothProvidersFailed(false);
            }
          },
          onTileWarning: (warn) => {
            if (!cancelled) setTileWarning(Boolean(warn));
          },
          onAllFailed: () => {
            if (!cancelled) setBothProvidersFailed(true);
          },
        });

        const markerLayer = L.layerGroup().addTo(map);

        map.on('zoomend', () => {
          if (cancelled) return;
          setCurrentZoom(map.getZoom());
          window.clearTimeout(debounceRef.current);
          debounceRef.current = window.setTimeout(() => {
            loadForCurrentView();
          }, 260);
        });

        map.on('moveend', () => {
          if (cancelled) return;
          setPendingArea(true);
        });

        mapRef.current = map;
        baseLayerCtrlRef.current = baseCtrl;
        markerLayerRef.current = markerLayer;

        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            if (mapRef.current) mapRef.current.invalidateSize({ animate: false });
          });
          resizeObserver.observe(containerRef.current);
        }

        setMapReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || t('nearby.mapLoadFailed', 'Unable to load interactive map.'));
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(debounceRef.current);
      resizeObserver?.disconnect();
      if (baseLayerCtrlRef.current) {
        baseLayerCtrlRef.current.dispose();
        baseLayerCtrlRef.current = null;
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      markerLayerRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap OpenFreeMap / Geoapify style seamlessly on light/dark switch
  useEffect(() => {
    if (!mapReady || !baseLayerCtrlRef.current) return;
    baseLayerCtrlRef.current.switchTheme(resolvedTheme);
  }, [resolvedTheme, mapReady]);

  // Keep latest viewport loader accessible to the persistent Realtime subscription
  useEffect(() => {
    loadForCurrentViewRef.current = loadForCurrentView;
  }, [loadForCurrentView]);

  // Real-time synchronization: invalidates cache and refreshes current zoom/bounds/filters silently
  useEffect(() => {
    if (!mapReady) return undefined;
    return createJobsRealtimeSubscription({
      channelName: 'worksphere-world-map-jobs-sync',
      onStatus: (status) => setRealtimeStatus(status),
      onJobsChanged: () => {
        loadForCurrentViewRef.current?.({ silent: true });
      },
    });
  }, [mapReady]);

  // Initial load & reload whenever Find Jobs filters change
  useEffect(() => {
    if (!mapReady) return;
    loadForCurrentView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, filtersSignature]);

  // Render hierarchical aggregate bubbles or individual street markers
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = markerLayerRef.current;
    if (!mapReady || !L || !map || !layer) return;

    layer.clearLayers();

    if (mapData.level === 'jobs') {
      for (const job of mapData.jobs) {
        const lat = Number(job.latitude);
        const lng = Number(job.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const isSelected = selectedJobId === job.id;
        const isSaved = savedSet.has(job.id);
        const marker = L.marker([lat, lng], {
          icon: createJobPinIcon(L, isSelected),
          title: job.title,
        });

        const locText = [job.locality, job.city, job.state_region, job.country_code]
          .filter(Boolean)
          .join(', ');
        const salaryText =
          job.salary_min || job.salary_max
            ? formatSalaryRange({
                salaryMin: job.salary_min,
                salaryMax: job.salary_max,
                currencyCode: job.currency_code,
                paymentFrequency: job.payment_frequency,
              })
            : '';
        const metaParts = [
          job.employment_type ? formatEnumLabel(job.employment_type, t) : '',
          job.work_mode ? formatEnumLabel(job.work_mode, t) : '',
          job.experience_required || '',
        ].filter(Boolean);

        const popupHtml = `
          <div style="min-width:205px;max-width:260px;font-family:Inter,sans-serif;line-height:1.35;">
            <div style="font-weight:700;font-size:13px;color:#0F172A;margin-bottom:2px;">${escapeHtml(job.title)}</div>
            ${locText ? `<div style="font-size:11px;color:#475569;">${escapeHtml(locText)}</div>` : ''}
            ${salaryText ? `<div style="font-size:11px;font-weight:600;color:#0F4C9C;margin-top:3px;">${escapeHtml(salaryText)}</div>` : ''}
            ${metaParts.length > 0 ? `<div style="font-size:11px;color:#64748B;margin-top:2px;">${escapeHtml(metaParts.join(' · '))}</div>` : ''}
            <div style="display:flex;align-items:center;gap:6px;margin-top:7px;">
              <a href="/jobs/${encodeURIComponent(job.id)}" data-ws-world-view="${escapeHtml(job.id)}" style="display:inline-block;padding:4px 10px;border-radius:6px;background:#0F4C9C;color:#FFFFFF;font-size:11px;font-weight:600;text-decoration:none;">
                ${escapeHtml(t('buttons.viewDetails', 'View Details'))}
              </a>
              ${
                onToggleSaveRef.current
                  ? `<button type="button" data-ws-world-save="${escapeHtml(job.id)}" style="padding:4px 9px;border-radius:6px;background:${isSaved ? '#EEF5FC' : '#F8FAFC'};border:1px solid ${isSaved ? '#0A66C2' : '#CBD5E1'};color:${isSaved ? '#0A66C2' : '#334155'};font-size:11px;font-weight:600;cursor:pointer;">
                      ${escapeHtml(isSaved ? t('buttons.saved', 'Saved') : t('buttons.save', 'Save'))}
                    </button>`
                  : ''
              }
            </div>
          </div>
        `;

        marker.bindPopup(popupHtml);
        marker.on('click', () => setSelectedJobId(job.id));
        marker.on('popupopen', (e) => {
          const root = e.popup.getElement();
          const vEl = root?.querySelector('[data-ws-world-view]');
          if (vEl) {
            vEl.addEventListener('click', (evt) => {
              evt.preventDefault();
              navigate(`/jobs/${job.id}`);
            });
          }
          const sEl = root?.querySelector('[data-ws-world-save]');
          if (sEl) {
            sEl.addEventListener('click', (evt) => {
              evt.preventDefault();
              onToggleSaveRef.current?.(job.id, isSaved);
            });
          }
        });
        marker.addTo(layer);
      }
      return;
    }

    // Aggregate level: country / state / city / locality
    for (const bucket of mapData.buckets) {
      const coords = resolveBucketCoords(bucket);
      if (!coords) continue;

      const countryObj = countriesCatalogue.find((c) => c.country_code === bucket.country_code);
      const displayLabel =
        bucket.level === 'country' && countryObj
          ? localizeCountryName(countryObj, language)
          : bucket.label;

      const marker = L.marker([coords.lat, coords.lng], {
        icon: createAggregateIcon(L, bucket.count, bucket.level),
        title: `${displayLabel} — ${bucket.count} ${t('worldMap.jobsWord', 'jobs')}`,
      });

      marker.on('click', () => {
        setSelectedLabel(displayLabel);
        const nextZoom = getNextZoomForLevel(bucket.level);
        map.setView([coords.lat, coords.lng], nextZoom, { animate: true });
        if (onSelectLocationFilter && bucket.level === 'country' && bucket.country_code) {
          onSelectLocationFilter({ country: bucket.country_code });
        }
      });

      marker.bindTooltip(
        `<div style="font-family:Inter,sans-serif;font-size:12px;">
          <strong>${escapeHtml(displayLabel)}</strong>: ${escapeHtml(String(bucket.count))} ${escapeHtml(t('worldMap.jobsWord', 'jobs'))}
          ${coords.isApproximateCentroid ? `<div style="font-size:10px;color:#64748B;">${escapeHtml(t('worldMap.centroidNote', 'Country center (coords missing)'))}</div>` : ''}
        </div>`,
        { direction: 'top', offset: [0, -18] }
      );
      marker.addTo(layer);
    }
  }, [mapReady, mapData, selectedJobId, savedSet, countriesCatalogue, language, t, navigate, onSelectLocationFilter]);

  const handleResetWorld = () => {
    setSelectedLabel('');
    setSelectedJobId(null);
    if (mapRef.current) {
      mapRef.current.setView(WORLD_CENTER, WORLD_ZOOM, { animate: true });
    }
    loadForCurrentView({
      overrideLevel: 'country',
      overrideBounds: { minLat: -90, minLng: -180, maxLat: 90, maxLng: 180 },
    });
  };

  const levelLabels = {
    country: t('worldMap.levelCountry', 'Countries'),
    state: t('worldMap.levelState', 'States / Regions'),
    city: t('worldMap.levelCity', 'Cities / Towns'),
    locality: t('worldMap.levelLocality', 'Localities'),
    jobs: t('worldMap.levelJobs', 'Job Locations'),
  };

  const visibleCount =
    mapData.level === 'jobs' ? mapData.jobs.length : mapData.buckets.length;

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3 sm:p-4">
      {/* Compact Worldwide Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ws-text)]">
            <Globe2 className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
            {t('worldMap.title', 'Worldwide Job Discovery Map')}
          </span>
          <span
            data-world-realtime-status={realtimeStatus}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
              realtimeStatus === 'SUBSCRIBED'
                ? 'border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] text-[var(--ws-success-text)]'
                : 'border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] text-[var(--ws-text-muted)]'
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                realtimeStatus === 'SUBSCRIBED' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
              )}
              aria-hidden="true"
            />
            {realtimeStatus === 'SUBSCRIBED'
              ? t('jobsRealtime.live', 'Live updates')
              : t('jobsRealtime.reconnecting', 'Auto-sync')}
          </span>
          <Badge variant="info" data-world-jobs-in-view>
            {t('worldMap.jobsInView', '{count} jobs in view', {
              count: formatCompactJobCount(mapData.totalInView),
            })}
          </Badge>
          <Badge variant="neutral" data-world-visible-locations>
            {t('worldMap.visibleLocations', '{count} locations', { count: visibleCount })}
          </Badge>
          <Badge variant="neutral">
            {levelLabels[currentLevel] || currentLevel}
            {` (z${currentZoom})`}
          </Badge>
          {selectedLabel ? (
            <Badge variant="primary">{selectedLabel}</Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={RotateCcw}
            onClick={handleResetWorld}
          >
            {t('worldMap.resetWorld', 'World view')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={isExpanded ? Minimize2 : Maximize2}
            onClick={() => setIsExpanded((v) => !v)}
          >
            {isExpanded
              ? t('worldMap.shrinkMap', 'Standard size')
              : t('worldMap.expandMap', 'Expand map')}
          </Button>
          <button
            type="button"
            data-world-toggle-panel
            onClick={() => setIsPanelCollapsed((v) => !v)}
            aria-expanded={!isPanelCollapsed}
            className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
          >
            {isPanelCollapsed ? (
              <>
                <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                {t('nearby.showResultsShort', 'Show list')}
              </>
            ) : (
              <>
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                {t('nearby.hideResultsShort', 'Hide list')}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Honest status notices */}
      {migrationMissing ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3 text-xs text-[var(--ws-danger-text)]"
        >
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => loadForCurrentView()}>
            {t('buttons.retry', 'Retry')}
          </Button>
        </div>
      ) : null}

      {mapData.remoteJobs > 0 || mapData.nonMappableJobs > 0 || mapData.truncated || mapData.remoteScopeNote ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-1.5 text-[11px] text-[var(--ws-text-muted)]">
          {mapData.remoteJobs > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
              {t(
                'worldMap.remoteNotice',
                '{count} eligible remote-only jobs are excluded from physical worksite pins (no fabricated coordinates).',
                { count: mapData.remoteJobs }
              )}
            </span>
          ) : null}
          {mapData.nonMappableJobs > 0 ? (
            <span>
              {t(
                'worldMap.nonMappableNotice',
                '{count} jobs without exact coordinates are tracked separately.',
                { count: mapData.nonMappableJobs }
              )}
            </span>
          ) : null}
          {mapData.truncated ? (
            <span className="font-medium text-[var(--ws-warning-text)]">
              {t(
                'worldMap.truncatedNotice',
                'Showing top {returned} of {total} locations/pins. Zoom in to explore more.',
                {
                  returned: mapData.level === 'jobs' ? mapData.returnedStreetJobs : mapData.returnedBuckets,
                  total: mapData.level === 'jobs' ? mapData.totalStreetJobs : mapData.totalBuckets,
                }
              )}
            </span>
          ) : null}
          {mapData.remoteScopeNote ? (
            <span className="font-medium text-[var(--ws-warning-text)]">
              {mapData.remoteScopeNote}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className={cn('relative', isPanelCollapsed ? 'lg:col-span-12' : 'lg:col-span-8')}>
          <div
            data-world-map-provider={activeProvider}
            className="relative overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]"
          >
            {loading ? (
                <div className="pointer-events-none absolute start-3 top-3 z-[460] inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface)]/95 px-2.5 py-1 text-[11px] font-medium text-[var(--ws-text)] shadow-sm">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--ws-accent-text)]" aria-hidden="true" />
                  {t('worldMap.loading', 'Updating map counts...')}
                </div>
              ) : null}

              {pendingArea ? (
                <div className="pointer-events-none absolute start-1/2 top-3 z-[460] -translate-x-1/2">
                  <button
                    type="button"
                    data-world-explore-area
                    onClick={() => loadForCurrentView()}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-accent-border)] bg-[var(--ws-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ws-accent-text)] shadow-md hover:bg-[var(--ws-accent-subtle)] cursor-pointer"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('nearby.exploreThisArea', 'Explore this area')}
                  </button>
                </div>
              ) : null}

              {!loading && !error && mapData.totalJobs === 0 ? (
                <div className="pointer-events-none absolute bottom-10 start-1/2 z-[450] -translate-x-1/2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)]/95 px-3 py-1.5 text-xs font-medium text-[var(--ws-text-secondary)] shadow-sm">
                  {t('worldMap.emptyWorld', 'No published jobs match the current filters.')}
                </div>
              ) : null}

              <div
                ref={containerRef}
                data-worldwide-map-container
                className={cn(
                  'w-full transition-[height] duration-[220ms] ease-out',
                  isExpanded ? 'h-[620px] sm:h-[720px]' : 'h-[440px] sm:h-[520px]'
                )}
                aria-label={t('worldMap.mapAriaLabel', 'Worldwide interactive job discovery map')}
              />

              {tileWarning || bothProvidersFailed ? (
                <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] px-3 py-1.5 text-[11px] text-[var(--ws-warning-text)]">
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {t(
                        'nearby.tileLoadWarning',
                        'Some map tiles failed to load. Check network access or retry the map provider.'
                      )}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBothProvidersFailed(false);
                      setTileWarning(false);
                      baseLayerCtrlRef.current?.retryPrimary();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--ws-warning-border)] bg-[var(--ws-surface)] px-2 py-0.5 font-semibold hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    {t('buttons.retry', 'Retry')}
                  </button>
                </div>
              ) : null}
            </div>
        </div>

        {/* Collapsible Summary / Drilldown Sidebar */}
        {!isPanelCollapsed ? (
          <div
            data-world-results-panel
            className="flex max-h-[520px] flex-col rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]/50 p-3 lg:col-span-4"
          >
            <div className="mb-2 flex items-center justify-between border-b border-[var(--ws-border-subtle)] pb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                {levelLabels[currentLevel] || currentLevel}
              </h3>
              <span className="text-[11px] text-[var(--ws-text-muted)]">
                {formatCompactJobCount(mapData.totalInView)}
              </span>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pe-1">
              {mapData.level === 'jobs' ? (
                mapData.jobs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--ws-text-muted)]">
                    {t('worldMap.noCoordsInView', 'No geolocated jobs in this viewport.')}
                  </p>
                ) : (
                  mapData.jobs.map((job) => (
                    <div
                      key={job.id}
                      onMouseEnter={() => setSelectedJobId(job.id)}
                      className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-2.5 text-xs transition-colors hover:border-[var(--ws-accent-border)]"
                    >
                      <Link
                        to={`/jobs/${job.id}`}
                        className="font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                      >
                        {job.title}
                      </Link>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--ws-text-muted)]">
                        {[job.locality, job.city, job.state_region].filter(Boolean).join(', ')}
                      </p>
                    </div>
                  ))
                )
              ) : mapData.buckets.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--ws-text-muted)]">
                  {t('worldMap.emptyWorld', 'No published jobs match the current filters.')}
                </p>
              ) : (
                mapData.buckets.map((bucket) => {
                  const countryObj = countriesCatalogue.find(
                    (c) => c.country_code === bucket.country_code
                  );
                  const displayLabel =
                    bucket.level === 'country' && countryObj
                      ? localizeCountryName(countryObj, language)
                      : bucket.label;
                  const coords = resolveBucketCoords(bucket);

                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      onClick={() => {
                        setSelectedLabel(displayLabel);
                        if (coords && mapRef.current) {
                          mapRef.current.setView(
                            [coords.lat, coords.lng],
                            getNextZoomForLevel(bucket.level),
                            { animate: true }
                          );
                        }
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-start text-xs transition-colors hover:border-[var(--ws-accent-border)] hover:bg-[var(--ws-accent-subtle)]/40 cursor-pointer"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-[var(--ws-text)]">
                        {displayLabel}
                      </span>
                      <Badge variant="info" className="shrink-0">
                        {formatCompactJobCount(bucket.count)}
                      </Badge>
                    </button>
                  );
                })
              )}
            </div>

            {!mapData.districtAvailable ? (
              <p className="mt-2 border-t border-[var(--ws-border-subtle)] pt-2 text-[10px] leading-snug text-[var(--ws-text-muted)]">
                {t(
                  'worldMap.districtNote',
                  'Administrative drilldown uses verified Country → State → City → Locality → Job coordinates (district column not yet in schema).'
                )}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
