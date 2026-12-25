import { useEffect, useRef, useState } from 'react';
import { AlertCircle, MapPin } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useTheme } from '../../../shared/hooks/useTheme';
import {
  getGeoapifyAttribution,
  getGeoapifyTileUrl,
  isGeoapifyConfigured,
} from '../services/geoapifyService';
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
  const size = isSelected ? 26 : 22;
  return L.divIcon({
    className: 'ws-map-job-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:2.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;">
      <span style="width:6px;height:6px;border-radius:9999px;background:#FFFFFF;"></span>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 4],
  });
}

/**
 * Interactive Leaflet.js map backed by Geoapify OpenStreetMap tiles.
 * - Dynamically imports Leaflet & its stylesheet so non-map pages pay zero bytes.
 * - Supports pan/zoom/touch, click-to-select, red draggable marker, radius circle,
 *   synchronized job markers with compact summary popups, and ResizeObserver
 *   invalidation for the collapsible sidebar.
 */
export function GeoapifyLocationMap({
  latitude,
  longitude,
  radiusKm = 100,
  showRadius = true,
  jobs = [],
  selectedJobId = null,
  onSelectLocation,
  onSelectJob,
  heightClass = 'h-[400px] sm:h-[460px]',
  className,
}) {
  const { t } = useLanguage();
  const { resolvedTheme } = useTheme();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const tileLayerRef = useRef(null);
  const redMarkerRef = useRef(null);
  const radiusCircleRef = useRef(null);
  const jobLayerRef = useRef(null);
  const onSelectLocationRef = useRef(onSelectLocation);
  const onSelectJobRef = useRef(onSelectJob);
  const lastRadiusRef = useRef(radiusKm);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState('');
  const [tileWarning, setTileWarning] = useState(false);

  const hasApiKey = isGeoapifyConfigured();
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

  // Initialize Leaflet dynamically once
  useEffect(() => {
    if (!hasApiKey || !containerRef.current) return undefined;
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

        const tiles = L.tileLayer(getGeoapifyTileUrl(resolvedTheme), {
          maxZoom: 19,
          attribution: getGeoapifyAttribution(),
        });
        tiles.on('tileerror', () => {
          if (!cancelled) setTileWarning(true);
        });
        tiles.addTo(map);

        const jobLayer = L.layerGroup().addTo(map);

        map.on('click', (event) => {
          const { lat, lng } = event.latlng;
          onSelectLocationRef.current?.({
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6)),
            source: 'map-click',
          });
        });

        mapRef.current = map;
        tileLayerRef.current = tiles;
        jobLayerRef.current = jobLayer;

        // Keep Leaflet correctly sized whenever collapsible sidebar or viewport resizes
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
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      tileLayerRef.current = null;
      redMarkerRef.current = null;
      radiusCircleRef.current = null;
      jobLayerRef.current = null;
      setMapReady(false);
    };
    // Intentionally initialize map once when API key presence changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasApiKey]);

  // Swap tile style seamlessly on light/dark theme switch
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!mapReady || !L || !map || !hasApiKey) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    setTileWarning(false);
    const nextTiles = L.tileLayer(getGeoapifyTileUrl(resolvedTheme), {
      maxZoom: 19,
      attribution: getGeoapifyAttribution(),
    });
    nextTiles.on('tileerror', () => setTileWarning(true));
    nextTiles.addTo(map);
    nextTiles.bringToBack();
    tileLayerRef.current = nextTiles;
  }, [resolvedTheme, mapReady, hasApiKey]);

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

  // Sync distinct job markers with displayed results
  useEffect(() => {
    const L = leafletRef.current;
    const layer = jobLayerRef.current;
    if (!mapReady || !L || !layer) return;

    layer.clearLayers();
    const list = Array.isArray(jobs) ? jobs : [];
    for (const job of list) {
      const jLat = Number(job.latitude);
      const jLng = Number(job.longitude);
      if (
        job.latitude == null ||
        job.longitude == null ||
        !Number.isFinite(jLat) ||
        !Number.isFinite(jLng)
      ) {
        continue;
      }

      const isSelected = selectedJobId === job.id;
      const marker = L.marker([jLat, jLng], {
        icon: createJobPinIcon(L, isSelected),
        title: job.title,
      });

      const distText =
        typeof job.distance_km === 'number' || Number.isFinite(Number(job.distance_km))
          ? `${Number(job.distance_km).toFixed(1)} km`
          : '';
      const locText = [job.locality, job.city, job.state_region].filter(Boolean).join(', ');
      const viewLabel = escapeHtml(t('nearby.viewJob', 'View Job'));

      const popupHtml = `
        <div style="min-width:190px;max-width:240px;font-family:Inter,sans-serif;line-height:1.35;">
          <div style="font-weight:700;font-size:13px;color:#0F172A;margin-bottom:3px;">${escapeHtml(job.title)}</div>
          ${locText ? `<div style="font-size:11px;color:#475569;">${escapeHtml(locText)}</div>` : ''}
          ${distText ? `<div style="font-size:11px;font-weight:600;color:#0F766E;margin-top:3px;">${escapeHtml(distText)}</div>` : ''}
          <a href="/jobs/${encodeURIComponent(job.id)}" data-ws-job-link="${escapeHtml(job.id)}" style="display:inline-block;margin-top:6px;padding:4px 10px;border-radius:6px;background:#0F4C9C;color:#FFFFFF;font-size:11px;font-weight:600;text-decoration:none;">
            ${viewLabel}
          </a>
        </div>
      `;
      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        onSelectJobRef.current?.(job.id);
      });
      marker.on('popupopen', (e) => {
        const el = e.popup.getElement()?.querySelector('[data-ws-job-link]');
        if (el) {
          el.addEventListener('click', (evt) => {
            evt.preventDefault();
            onSelectJobRef.current?.(job.id, { navigate: true });
          });
        }
      });
      marker.addTo(layer);
    }
  }, [mapReady, jobs, selectedJobId, t]);

  if (!hasApiKey) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-6 text-center',
          heightClass,
          className
        )}
      >
        <MapPin className="h-8 w-8 text-[var(--ws-text-muted)]" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold text-[var(--ws-text)]">
          {t('nearby.mapKeyMissingTitle', 'Interactive map unavailable')}
        </p>
        <p className="mt-1 max-w-sm text-xs text-[var(--ws-text-muted)]">
          {t(
            'nearby.mapKeyMissingDesc',
            'Add a restricted Geoapify key (VITE_GEOAPIFY_API_KEY) to enable map tiles and address search. Use my location and manual coordinates still work.'
          )}
        </p>
      </div>
    );
  }

  return (
    <div className={cn('relative overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]', className)}>
      <div
        ref={containerRef}
        className={cn('w-full', heightClass)}
        aria-label={t('nearby.mapAriaLabel', 'Interactive nearby jobs map')}
      />
      {mapError ? (
        <div role="alert" className="flex items-center gap-2 border-t border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] px-3 py-2 text-xs text-[var(--ws-danger-text)]">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mapError}</span>
        </div>
      ) : null}
      {tileWarning && !mapError ? (
        <div role="status" className="flex items-center gap-2 border-t border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] px-3 py-1.5 text-[11px] text-[var(--ws-warning-text)]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {t(
              'nearby.tileLoadWarning',
              'Some map tiles failed to load. Check network access or API key domain restrictions.'
            )}
          </span>
        </div>
      ) : null}
    </div>
  );
}
