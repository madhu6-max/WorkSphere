import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Compass, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useTheme } from '../../../shared/hooks/useTheme';
import {
  MAP_PROVIDERS,
  createHybridBaseLayerController,
} from '../../../shared/utils/hybridMapProvider';
import { clusterJobsByPixel } from '../utils/clusterJobs';
import { cn } from '../../../shared/utils/cn';

const DEFAULT_CENTER = [17.385, 78.4867]; // India central hub (Hyderabad) initial viewport when no selection yet

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createRedPinIcon(L) {
  return L.divIcon({
    className: 'ws-map-red-pin',
    html: `<div style="width:28px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));">
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M14 0C6.268 0 0 6.268 0 14c0 9.625 14 22 14 22s14-12.375 14-22C28 6.268 21.732 0 14 0z" fill="#DC2626" stroke="#FFFFFF" stroke-width="2"/>
        <circle cx="14" cy="14" r="5" fill="#FFFFFF"/>
      </svg>
    </div>`,
    iconSize: [28, 36],
    iconAnchor: [14, 36],
    popupAnchor: [0, -34],
  });
}

function createJobPinIcon(L, isSelected = false) {
  const fill = isSelected ? '#0D9488' : '#0F4C9C';
  const size = isSelected ? 28 : 22;
  const ring = isSelected ? 'box-shadow:0 0 0 4px rgba(13,148,136,0.28),0 2px 6px rgba(15,23,42,0.35);' : 'box-shadow:0 2px 6px rgba(15,23,42,0.35);';
  return L.divIcon({
    className: isSelected ? 'ws-map-job-pin ws-map-job-pin-selected' : 'ws-map-job-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:2.5px solid #FFFFFF;${ring}display:flex;align-items:center;justify-content:center;transition:transform 150ms ease;">
      <span style="width:6px;height:6px;border-radius:9999px;background:#FFFFFF;"></span>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 4],
  });
}

function createClusterIcon(L, count, containsSelected = false) {
  const size = count >= 50 ? 44 : count >= 10 ? 38 : 34;
  const bg = containsSelected ? '#0D9488' : '#0F2942';
  return L.divIcon({
    className: 'ws-map-cluster-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;font-family:Inter,sans-serif;font-size:12px;font-weight:700;">
      ${escapeHtml(count)}
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 4],
  });
}

function approxKmBetween(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Interactive Leaflet.js map backed by Geoapify OpenStreetMap tiles.
 * - Dynamically imports Leaflet & its stylesheet so non-map pages pay zero bytes.
 * - Supports pan/zoom/touch, click-to-select, red draggable marker, radius circle,
 *   pixel-proximity marker clustering with real counts, Save-in-popup, Explore This Area,
 *   expandable map height, and ResizeObserver invalidation for collapsible panels/sidebar.
 */
export function GeoapifyLocationMap({
  latitude,
  longitude,
  radiusKm = 100,
  showRadius = true,
  jobs = [],
  totalResultsCount = null,
  savedJobIds = null,
  selectedJobId = null,
  onSelectLocation,
  onSelectJob,
  onToggleSaveJob,
  onExploreArea,
  allowExpand = true,
  heightClass = 'h-[400px] sm:h-[460px]',
  className,
}) {
  const { t } = useLanguage();
  const { resolvedTheme } = useTheme();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const baseLayerCtrlRef = useRef(null);
  const redMarkerRef = useRef(null);
  const radiusCircleRef = useRef(null);
  const jobLayerRef = useRef(null);
  const onSelectLocationRef = useRef(onSelectLocation);
  const onSelectJobRef = useRef(onSelectJob);
  const onToggleSaveJobRef = useRef(onToggleSaveJob);
  const lastRadiusRef = useRef(radiusKm);
  const lastCenterRef = useRef({ lat: null, lng: null });

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState('');
  const [tileWarning, setTileWarning] = useState(false);
  const [activeProvider, setActiveProvider] = useState(MAP_PROVIDERS.OPENFREEMAP);
  const [bothProvidersFailed, setBothProvidersFailed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [zoomVersion, setZoomVersion] = useState(0);
  const [exploreCenter, setExploreCenter] = useState(null);

  const hasCoords =
    latitude !== '' &&
    longitude !== '' &&
    latitude != null &&
    longitude != null &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude));

  useEffect(() => {
    onSelectLocationRef.current = onSelectLocation;
  }, [onSelectLocation]);

  useEffect(() => {
    onSelectJobRef.current = onSelectJob;
  }, [onSelectJob]);

  useEffect(() => {
    onToggleSaveJobRef.current = onToggleSaveJob;
  }, [onToggleSaveJob]);

  useEffect(() => {
    lastCenterRef.current = hasCoords
      ? { lat: Number(latitude), lng: Number(longitude) }
      : { lat: null, lng: null };
    setExploreCenter(null);
  }, [hasCoords, latitude, longitude]);

  // Initialize Leaflet + Hybrid OpenFreeMap (primary) / Geoapify (fallback) once
  useEffect(() => {
    if (!containerRef.current) return undefined;
    let cancelled = false;
    let resizeObserver;

    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([leafletMod]) => {
        if (cancelled || !containerRef.current) return;
        const L = leafletMod.default || leafletMod;
        leafletRef.current = L;

        const initialCenter = hasCoords ? [Number(latitude), Number(longitude)] : DEFAULT_CENTER;
        const initialZoom = hasCoords ? 10 : 5;

        const map = L.map(containerRef.current, {
          center: initialCenter,
          zoom: initialZoom,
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

        const jobLayer = L.layerGroup().addTo(map);

        map.on('click', (event) => {
          const { lat, lng } = event.latlng;
          onSelectLocationRef.current?.({
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6)),
            source: 'map-click',
          });
        });

        map.on('zoomend moveend', () => {
          if (cancelled) return;
          setZoomVersion((v) => v + 1);
          const center = map.getCenter();
          const prev = lastCenterRef.current;
          if (prev.lat != null && prev.lng != null) {
            const movedKm = approxKmBetween(prev.lat, prev.lng, center.lat, center.lng);
            if (movedKm > Math.max(8, Number(lastRadiusRef.current || 100) * 0.2)) {
              setExploreCenter({
                latitude: Number(center.lat.toFixed(6)),
                longitude: Number(center.lng.toFixed(6)),
              });
            } else {
              setExploreCenter(null);
            }
          }
        });

        mapRef.current = map;
        baseLayerCtrlRef.current = baseCtrl;
        jobLayerRef.current = jobLayer;

        // Keep Leaflet correctly sized whenever collapsible sidebar, results panel, or viewport resizes
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            if (mapRef.current) {
              mapRef.current.invalidateSize({ animate: false });
            }
          });
          resizeObserver.observe(containerRef.current);
        }

        setMapReady(true);
        setMapError('');
      })
      .catch((err) => {
        if (!cancelled) {
          setMapError(err?.message || t('nearby.mapLoadFailed', 'Unable to load interactive map.'));
        }
      });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (baseLayerCtrlRef.current) {
        baseLayerCtrlRef.current.dispose();
        baseLayerCtrlRef.current = null;
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      redMarkerRef.current = null;
      radiusCircleRef.current = null;
      jobLayerRef.current = null;
      setMapReady(false);
    };
    // Intentionally initialize map once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap OpenFreeMap / Geoapify style seamlessly on light/dark theme switch
  useEffect(() => {
    if (!mapReady || !baseLayerCtrlRef.current) return;
    baseLayerCtrlRef.current.switchTheme(resolvedTheme);
  }, [resolvedTheme, mapReady]);

  // Sync red draggable marker and geographical radius circle
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!mapReady || !L || !map) return;

    if (!hasCoords) {
      if (redMarkerRef.current) {
        map.removeLayer(redMarkerRef.current);
        redMarkerRef.current = null;
      }
      if (radiusCircleRef.current) {
        map.removeLayer(radiusCircleRef.current);
        radiusCircleRef.current = null;
      }
      return;
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    const latLng = [lat, lng];

    if (!redMarkerRef.current) {
      const marker = L.marker(latLng, {
        draggable: true,
        icon: createRedPinIcon(L),
        title: t('nearby.selectedLocationPin', 'Selected search location (drag to move)'),
        zIndexOffset: 1000,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onSelectLocationRef.current?.({
          latitude: Number(pos.lat.toFixed(6)),
          longitude: Number(pos.lng.toFixed(6)),
          source: 'marker-drag',
        });
      });
      redMarkerRef.current = marker;
      map.setView(latLng, showRadius ? Math.max(6, Math.min(12, Math.round(13 - Math.log2(Math.max(5, radiusKm))))) : 13);
    } else {
      const cur = redMarkerRef.current.getLatLng();
      if (Math.abs(cur.lat - lat) > 0.00001 || Math.abs(cur.lng - lng) > 0.00001) {
        redMarkerRef.current.setLatLng(latLng);
        map.panTo(latLng, { animate: true });
      }
    }

    if (showRadius && Number.isFinite(Number(radiusKm)) && Number(radiusKm) > 0) {
      const meters = Number(radiusKm) * 1000;
      if (!radiusCircleRef.current) {
        radiusCircleRef.current = L.circle(latLng, {
          radius: meters,
          color: '#0F4C9C',
          weight: 2,
          fillColor: '#0F4C9C',
          fillOpacity: 0.1,
        }).addTo(map);
        map.fitBounds(radiusCircleRef.current.getBounds(), { padding: [24, 24] });
      } else {
        radiusCircleRef.current.setLatLng(latLng);
        radiusCircleRef.current.setRadius(meters);
        if (lastRadiusRef.current !== radiusKm) {
          map.fitBounds(radiusCircleRef.current.getBounds(), { padding: [24, 24] });
        }
      }
    } else if (radiusCircleRef.current) {
      map.removeLayer(radiusCircleRef.current);
      radiusCircleRef.current = null;
    }
    lastRadiusRef.current = radiusKm;
  }, [mapReady, hasCoords, latitude, longitude, radiusKm, showRadius, t]);

  // Smoothly pan to highlighted job card if outside current map bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !selectedJobId) return;
    const job = (Array.isArray(jobs) ? jobs : []).find((j) => j.id === selectedJobId);
    if (!job) return;
    const jLat = Number(job.latitude);
    const jLng = Number(job.longitude);
    if (!Number.isFinite(jLat) || !Number.isFinite(jLng)) return;
    if (!map.getBounds().contains([jLat, jLng])) {
      map.panTo([jLat, jLng], { animate: true });
    }
  }, [mapReady, selectedJobId, jobs]);

  // Render clustered or individual job markers synced with current zoom & results
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = jobLayerRef.current;
    if (!mapReady || !L || !map || !layer) return;

    layer.clearLayers();
    const list = Array.isArray(jobs) ? jobs : [];
    const currentZoom = map.getZoom();
    const clusterRadius = currentZoom >= 14 ? 12 : 48;

    const clusters = clusterJobsByPixel(
      list,
      (lat, lng) => map.latLngToContainerPoint([lat, lng]),
      clusterRadius
    );

    const savedSet = savedJobIds instanceof Set ? savedJobIds : new Set(savedJobIds || []);

    for (const cluster of clusters) {
      if (cluster.isCluster) {
        const containsSelected = cluster.jobs.some((j) => j.id === selectedJobId);
        const marker = L.marker([cluster.lat, cluster.lng], {
          icon: createClusterIcon(L, cluster.count, containsSelected),
          title: t('nearby.clusterTooltip', '{count} jobs in this area (click to zoom)', {
            count: cluster.count,
          }),
          zIndexOffset: containsSelected ? 600 : 300,
        });
        marker.on('click', () => {
          const bounds = L.latLngBounds(cluster.points);
          if (bounds.isValid()) {
            map.fitBounds(bounds.pad(0.25), { maxZoom: Math.min(16, currentZoom + 2) });
          } else {
            map.setView([cluster.lat, cluster.lng], Math.min(16, currentZoom + 2));
          }
        });
        marker.addTo(layer);
        continue;
      }

      const job = cluster.jobs[0];
      const isSelected = selectedJobId === job.id;
      const isSaved = savedSet.has(job.id);
      const marker = L.marker([cluster.lat, cluster.lng], {
        icon: createJobPinIcon(L, isSelected),
        title: job.title,
        zIndexOffset: isSelected ? 700 : 200,
      });

      const distText =
        job.distance_km != null && Number.isFinite(Number(job.distance_km))
          ? `${Number(job.distance_km).toFixed(1)} km`
          : '';
      const locText = [job.locality, job.city, job.state_region].filter(Boolean).join(', ');
      const viewLabel = escapeHtml(t('nearby.viewJob', 'View Job'));
      const saveLabel = escapeHtml(
        isSaved ? t('buttons.saved', 'Saved') : t('buttons.save', 'Save')
      );

      const saveBtnHtml = onToggleSaveJobRef.current
        ? `<button type="button" data-ws-job-save="${escapeHtml(job.id)}" style="margin-top:6px;margin-left:6px;padding:4px 9px;border-radius:6px;background:${isSaved ? '#EEF5FC' : '#F8FAFC'};border:1px solid ${isSaved ? '#0A66C2' : '#CBD5E1'};color:${isSaved ? '#0A66C2' : '#334155'};font-size:11px;font-weight:600;cursor:pointer;">
            ${saveLabel}
          </button>`
        : '';

      const popupHtml = `
        <div style="min-width:195px;max-width:250px;font-family:Inter,sans-serif;line-height:1.35;">
          <div style="font-weight:700;font-size:13px;color:#0F172A;margin-bottom:3px;">${escapeHtml(job.title)}</div>
          ${locText ? `<div style="font-size:11px;color:#475569;">${escapeHtml(locText)}</div>` : ''}
          ${distText ? `<div style="font-size:11px;font-weight:600;color:#0F766E;margin-top:3px;">${escapeHtml(distText)}</div>` : ''}
          <div style="display:flex;align-items:center;flex-wrap:wrap;">
            <a href="/jobs/${encodeURIComponent(job.id)}" data-ws-job-link="${escapeHtml(job.id)}" style="display:inline-block;margin-top:6px;padding:4px 10px;border-radius:6px;background:#0F4C9C;color:#FFFFFF;font-size:11px;font-weight:600;text-decoration:none;">
              ${viewLabel}
            </a>
            ${saveBtnHtml}
          </div>
        </div>
      `;
      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        onSelectJobRef.current?.(job.id);
      });
      marker.on('popupopen', (e) => {
        const root = e.popup.getElement();
        const viewEl = root?.querySelector('[data-ws-job-link]');
        if (viewEl) {
          viewEl.addEventListener('click', (evt) => {
            evt.preventDefault();
            onSelectJobRef.current?.(job.id, { navigate: true });
          });
        }
        const saveEl = root?.querySelector('[data-ws-job-save]');
        if (saveEl) {
          saveEl.addEventListener('click', (evt) => {
            evt.preventDefault();
            onToggleSaveJobRef.current?.(job.id);
          });
        }
      });
      marker.addTo(layer);
    }
  }, [mapReady, jobs, selectedJobId, savedJobIds, zoomVersion, t]);

  const loadedPinCount = (Array.isArray(jobs) ? jobs : []).filter(
    (j) => j.latitude != null && j.longitude != null && Number.isFinite(Number(j.latitude)) && Number.isFinite(Number(j.longitude))
  ).length;

  const activeHeight = isExpanded ? 'h-[580px] sm:h-[680px]' : heightClass;

  return (
    <div
      data-map-provider={activeProvider}
      className={cn('relative overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]', className)}
    >
      {/* Compact Map Overlay Controls */}
      <div className="pointer-events-none absolute end-3 top-3 z-[450] flex items-center gap-2">
        {totalResultsCount != null && totalResultsCount > 0 ? (
          <span
            data-map-marker-count
            className="pointer-events-auto rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)]/95 px-2.5 py-1 text-[11px] font-semibold text-[var(--ws-text)] shadow-sm backdrop-blur-xs"
          >
            {t('nearby.loadedMarkersBadge', '{loaded} / {total} pins', {
              loaded: loadedPinCount,
              total: totalResultsCount,
            })}
          </span>
        ) : null}
        {allowExpand ? (
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            aria-label={
              isExpanded
                ? t('nearby.shrinkMapAria', 'Reduce map height')
                : t('nearby.expandMapAria', 'Expand map height')
            }
            title={
              isExpanded
                ? t('nearby.shrinkMapAria', 'Reduce map height')
                : t('nearby.expandMapAria', 'Expand map height')
            }
            className="pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)]/95 text-[var(--ws-text-secondary)] shadow-sm backdrop-blur-xs transition-colors hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
          >
            {isExpanded ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
          </button>
        ) : null}
      </div>

      {/* Optional Explore This Area button after user pans away */}
      {onExploreArea && exploreCenter ? (
        <div className="pointer-events-none absolute start-1/2 top-3 z-[450] -translate-x-1/2">
          <button
            type="button"
            data-explore-this-area
            onClick={() => {
              const target = exploreCenter;
              setExploreCenter(null);
              onExploreArea(target);
            }}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-accent-border)] bg-[var(--ws-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ws-accent-text)] shadow-md transition-colors hover:bg-[var(--ws-accent-subtle)] cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            {t('nearby.exploreThisArea', 'Explore this area')}
          </button>
        </div>
      ) : null}

      <div
        ref={containerRef}
        className={cn('w-full transition-[height] duration-[220ms] ease-out', activeHeight)}
        aria-label={t('nearby.mapAriaLabel', 'Interactive nearby jobs map')}
      />
      {mapError ? (
        <div role="alert" className="flex items-center gap-2 border-t border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] px-3 py-2 text-xs text-[var(--ws-danger-text)]">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mapError}</span>
        </div>
      ) : null}
      {(tileWarning || bothProvidersFailed) && !mapError ? (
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
  );
}
