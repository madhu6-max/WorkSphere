import {
  getGeoapifyAttribution,
  getGeoapifyTileUrl,
  isGeoapifyConfigured,
} from '../../features/nearby-jobs/services/geoapifyService';

export const OPENFREEMAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

export const MAP_PROVIDERS = {
  OPENFREEMAP: 'openfreemap',
  GEOAPIFY: 'geoapify',
  NONE: 'none',
};

const OPENFREEMAP_LOAD_TIMEOUT_MS = 9000;

export function getOpenFreeMapStyleUrl(theme = 'light') {
  return theme === 'dark' ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.light;
}

export function getOpenFreeMapAttribution() {
  return '&copy; <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
}

export function getHybridGeoapifyAttribution() {
  return `${getGeoapifyAttribution()} (Fallback tiles)`;
}

/**
 * Safe WebGL capability check without throwing on headless/restricted GPUs.
 */
export function isWebGLSupported() {
  try {
    if (typeof document === 'undefined') return false;
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Dynamically imports MapLibre GL, its CSS, Vite worker URL, and Leaflet adapter
 * strictly on demand when a map actually mounts.
 */
async function loadMapLibreAdapter() {
  const [maplibreMod, glLeafletMod, workerUrlMod] = await Promise.all([
    import('maplibre-gl'),
    import('@maplibre/maplibre-gl-leaflet'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ]);

  const setWorkerUrl =
    maplibreMod.setWorkerUrl || maplibreMod.default?.setWorkerUrl;
  const workerUrl = workerUrlMod?.default;
  if (typeof setWorkerUrl === 'function' && workerUrl) {
    setWorkerUrl(workerUrl);
  }

  const maplibreGL = glLeafletMod.maplibreGL || glLeafletMod.default;
  return { maplibreGL, maplibreMod };
}

/**
 * Attaches a hybrid base layer to an existing Leaflet map instance:
 * - Primary: OpenFreeMap vector tiles (free, no API key required)
 * - Fallback: Geoapify raster tiles (only loaded if OpenFreeMap fails or WebGL unavailable)
 * - Never mounts both background tile layers simultaneously.
 * - Preserves map center, zoom, and all Leaflet markers/circles on fallback or theme switch.
 */
export function createHybridBaseLayerController({
  L,
  map,
  initialTheme = 'light',
  onProviderChange,
  onTileWarning,
  onAllFailed,
  loadTimeoutMs = OPENFREEMAP_LOAD_TIMEOUT_MS,
}) {
  let disposed = false;
  let currentTheme = initialTheme === 'dark' ? 'dark' : 'light';
  let activeProvider = MAP_PROVIDERS.NONE;
  let activeLayer = null;
  let fallbackUsed = false;
  let loadTimer = null;
  let tileErrorCount = 0;

  const clearLoadTimer = () => {
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
  };

  const removeActiveLayer = () => {
    clearLoadTimer();
    if (activeLayer && map) {
      try {
        map.removeLayer(activeLayer);
      } catch {
        // Ignore if map was already torn down
      }
      activeLayer = null;
    }
  };

  const attachGeoapifyFallback = (reason) => {
    if (disposed) return;
    if (activeProvider === MAP_PROVIDERS.GEOAPIFY) return;
    fallbackUsed = true;
    removeActiveLayer();

    if (!isGeoapifyConfigured()) {
      activeProvider = MAP_PROVIDERS.NONE;
      onProviderChange?.(MAP_PROVIDERS.NONE, reason);
      onAllFailed?.(reason || 'OpenFreeMap unavailable and Geoapify API key not configured.');
      return;
    }

    tileErrorCount = 0;
    const url = getGeoapifyTileUrl(currentTheme);
    const layer = L.tileLayer(url, {
      maxZoom: 19,
      attribution: getHybridGeoapifyAttribution(),
      pane: 'tilePane',
    });

    layer.on('tileerror', () => {
      if (disposed) return;
      tileErrorCount += 1;
      if (tileErrorCount >= 2) {
        onTileWarning?.(true);
        onAllFailed?.('Both OpenFreeMap and Geoapify fallback tiles failed to load.');
      }
    });

    layer.addTo(map);
    if (typeof layer.bringToBack === 'function') layer.bringToBack();
    activeLayer = layer;
    activeProvider = MAP_PROVIDERS.GEOAPIFY;
    onTileWarning?.(false);
    onProviderChange?.(MAP_PROVIDERS.GEOAPIFY, reason);
  };

  const attachOpenFreeMap = async () => {
    if (disposed) return;
    if (!isWebGLSupported()) {
      attachGeoapifyFallback('webgl-unsupported');
      return;
    }

    removeActiveLayer();
    let adapter;
    try {
      adapter = await loadMapLibreAdapter();
    } catch {
      attachGeoapifyFallback('maplibre-import-failed');
      return;
    }

    if (disposed || !map) return;

    try {
      const styleUrl = getOpenFreeMapStyleUrl(currentTheme);
      const layer = adapter.maplibreGL({
        style: styleUrl,
        attribution: getOpenFreeMapAttribution(),
        attributionControl: {
          customAttribution: getOpenFreeMapAttribution(),
        },
        interactive: false,
        pane: 'tilePane',
      });

      layer.addTo(map);
      activeLayer = layer;
      activeProvider = MAP_PROVIDERS.OPENFREEMAP;
      onTileWarning?.(false);
      onProviderChange?.(MAP_PROVIDERS.OPENFREEMAP, 'primary');

      const glMap =
        typeof layer.getMaplibreMap === 'function' ? layer.getMaplibreMap() : null;
      if (!glMap) {
        attachGeoapifyFallback('gl-map-unavailable');
        return;
      }

      let loaded = false;
      loadTimer = setTimeout(() => {
        if (!disposed && !loaded && !fallbackUsed) {
          attachGeoapifyFallback('openfreemap-timeout');
        }
      }, loadTimeoutMs);

      glMap.once('load', () => {
        loaded = true;
        clearLoadTimer();
      });

      glMap.on('error', (evt) => {
        if (disposed || fallbackUsed) return;
        const msg = String(evt?.error?.message || evt?.message || '');
        // Trigger clean fallback on style, source, or WebGL context failures
        if (!loaded || /style|failed to fetch|network|webgl|worker|404|403|5\d\d/i.test(msg)) {
          attachGeoapifyFallback('openfreemap-error');
        }
      });
    } catch {
      attachGeoapifyFallback('openfreemap-init-failed');
    }
  };

  // Start primary OpenFreeMap provider
  attachOpenFreeMap();

  return {
    switchTheme(nextTheme) {
      const normalized = nextTheme === 'dark' ? 'dark' : 'light';
      if (normalized === currentTheme || disposed) return;
      currentTheme = normalized;

      if (activeProvider === MAP_PROVIDERS.OPENFREEMAP && activeLayer) {
        const glMap =
          typeof activeLayer.getMaplibreMap === 'function'
            ? activeLayer.getMaplibreMap()
            : null;
        if (glMap && typeof glMap.setStyle === 'function') {
          try {
            glMap.setStyle(getOpenFreeMapStyleUrl(currentTheme));
            return;
          } catch {
            attachGeoapifyFallback('openfreemap-style-switch-failed');
            return;
          }
        }
      }

      if (activeProvider === MAP_PROVIDERS.GEOAPIFY) {
        removeActiveLayer();
        activeProvider = MAP_PROVIDERS.NONE;
        attachGeoapifyFallback('theme-switch');
      }
    },
    retryPrimary() {
      if (disposed) return;
      fallbackUsed = false;
      tileErrorCount = 0;
      onTileWarning?.(false);
      attachOpenFreeMap();
    },
    getProvider() {
      return activeProvider;
    },
    dispose() {
      disposed = true;
      removeActiveLayer();
      activeProvider = MAP_PROVIDERS.NONE;
    },
  };
}
