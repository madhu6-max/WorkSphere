import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Loader2, MapPin, Search, X } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  isGeoapifyConfigured,
  reverseGeocodeGeoapify,
  searchGeoapifyPlaces,
} from '../services/geoapifyService';
import { cn } from '../../../shared/utils/cn';

const LazyGeoapifyLocationMap = lazy(() =>
  import('./GeoapifyLocationMap').then((m) => ({ default: m.GeoapifyLocationMap }))
);

/**
 * Reusable Location Picker combining:
 * - Debounced Geoapify address autocomplete (with AbortController cancellation)
 * - Lazy-loaded interactive Leaflet + Geoapify map with red draggable marker
 * - Reverse geocoding for clicked/dragged marker coordinates
 * - Optional collapsed Advanced Location section for manual lat/lng entry
 */
export function LocationPicker({
  latitude,
  longitude,
  radiusKm = 100,
  showRadius = false,
  jobs = [],
  totalResultsCount = null,
  savedJobIds = null,
  selectedJobId = null,
  addressLabel = '',
  onChangeLocation,
  onSelectJob,
  onToggleSaveJob,
  onExploreArea,
  onManualCoordinateChange,
  allowExpand = true,
  mapHeightClass = 'h-[360px] sm:h-[420px]',
  showAdvancedDefault = false,
  hideAdvanced = false,
  className,
}) {
  const { t, language } = useLanguage();
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(showAdvancedDefault);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);

  const wrapperRef = useRef(null);
  const autocompleteAbortRef = useRef(null);
  const reverseAbortRef = useRef(null);
  const hasApiKey = isGeoapifyConfigured();

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Debounced Geoapify Autocomplete
  useEffect(() => {
    if (!hasApiKey) return undefined;
    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchError('');
      setIsSearching(false);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      autocompleteAbortRef.current?.abort();
      const controller = new AbortController();
      autocompleteAbortRef.current = controller;
      setIsSearching(true);
      setSearchError('');

      searchGeoapifyPlaces(trimmed, { language, signal: controller.signal })
        .then((list) => {
          setSuggestions(list);
          setShowDropdown(true);
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          setSuggestions([]);
          setSearchError(err?.message || t('nearby.autocompleteError', 'Location search failed.'));
        })
        .finally(() => {
          if (autocompleteAbortRef.current === controller) {
            setIsSearching(false);
          }
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchText, language, hasApiKey, t]);

  useEffect(() => () => {
    autocompleteAbortRef.current?.abort();
    reverseAbortRef.current?.abort();
  }, []);

  const handleChooseSuggestion = (place) => {
    setShowDropdown(false);
    setSuggestions([]);
    setSearchText(place.formatted);
    setSearchError('');
    onChangeLocation?.({
      latitude: place.latitude,
      longitude: place.longitude,
      formatted: place.formatted,
      locality: place.locality,
      city: place.city,
      stateRegion: place.stateRegion,
      postalCode: place.postalCode,
      countryCode: place.countryCode,
      source: 'autocomplete',
    });
  };

  const handleMapSelect = async ({ latitude: lat, longitude: lng, source }) => {
    onChangeLocation?.({
      latitude: lat,
      longitude: lng,
      formatted: addressLabel || '',
      source,
    });

    if (!hasApiKey) return;
    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    setIsResolvingAddress(true);
    try {
      const place = await reverseGeocodeGeoapify(lat, lng, {
        language,
        signal: controller.signal,
      });
      if (place) {
        onChangeLocation?.({
          latitude: lat,
          longitude: lng,
          formatted: place.formatted,
          locality: place.locality,
          city: place.city,
          stateRegion: place.stateRegion,
          postalCode: place.postalCode,
          countryCode: place.countryCode,
          source: 'reverse-geocode',
        });
      }
    } catch {
      // Non-blocking: keep exact selected coordinates
    } finally {
      if (reverseAbortRef.current === controller) {
        setIsResolvingAddress(false);
      }
    }
  };

  const hasCoords =
    latitude !== '' &&
    longitude !== '' &&
    latitude != null &&
    longitude != null &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude));

  return (
    <div className={cn('space-y-3', className)}>
      {/* Address Search & Autocomplete */}
      <div ref={wrapperRef} className="relative">
        <label htmlFor="ws-location-search" className="sr-only">
          {t('nearby.searchLocationPlaceholder', 'Search city, town, village, locality, PIN code, or address...')}
        </label>
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute start-3 h-4 w-4 text-[var(--ws-text-muted)]" aria-hidden="true" />
          <input
            id="ws-location-search"
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onFocus={() => {
              if (suggestions.length > 0) setShowDropdown(true);
            }}
            disabled={!hasApiKey}
            placeholder={t(
              'nearby.searchLocationPlaceholder',
              'Search city, town, village, locality, PIN code, or address...'
            )}
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={showDropdown && suggestions.length > 0}
            className="w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] py-2.5 ps-9 pe-10 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] focus:border-[var(--ws-accent)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
          {isSearching ? (
            <Loader2 className="absolute end-3 h-4 w-4 animate-spin text-[var(--ws-text-muted)]" aria-hidden="true" />
          ) : searchText ? (
            <button
              type="button"
              onClick={() => {
                setSearchText('');
                setSuggestions([]);
                setShowDropdown(false);
              }}
              aria-label={t('nearby.clearSearchAria', 'Clear location search')}
              className="absolute end-2.5 rounded p-1 text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {showDropdown && suggestions.length > 0 ? (
          <ul
            role="listbox"
            className="absolute z-[1200] mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-elevated)] py-1 shadow-[var(--ws-shadow-md)]"
          >
            {suggestions.map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  role="option"
                  onClick={() => handleChooseSuggestion(place)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-start text-xs text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{place.formatted}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {searchError ? (
          <p role="alert" className="mt-1 text-xs text-[var(--ws-danger-text)]">
            {searchError}
          </p>
        ) : null}
      </div>

      {/* Interactive Lazy-Loaded Map */}
      <Suspense
        fallback={
          <div
            className={cn(
              'flex items-center justify-center rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] text-xs text-[var(--ws-text-muted)]',
              mapHeightClass
            )}
          >
            <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />
            {t('nearby.loadingMap', 'Loading interactive map...')}
          </div>
        }
      >
        <LazyGeoapifyLocationMap
          latitude={latitude}
          longitude={longitude}
          radiusKm={radiusKm}
          showRadius={showRadius}
          jobs={jobs}
          totalResultsCount={totalResultsCount}
          savedJobIds={savedJobIds}
          selectedJobId={selectedJobId}
          onSelectLocation={handleMapSelect}
          onSelectJob={onSelectJob}
          onToggleSaveJob={onToggleSaveJob}
          onExploreArea={onExploreArea}
          allowExpand={allowExpand}
          heightClass={mapHeightClass}
        />
      </Suspense>

      {/* Selected Location Confirmation */}
      {hasCoords ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2 text-[var(--ws-text)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--ws-success-text)]" aria-hidden="true" />
            <span className="truncate font-medium">
              {isResolvingAddress
                ? t('nearby.resolvingAddress', 'Finding address...')
                : addressLabel ||
                  `${Number(latitude).toFixed(4)}, ${Number(longitude).toFixed(4)}`}
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-[var(--ws-text-muted)]">
            {Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)}
          </span>
        </div>
      ) : (
        <p className="text-xs text-[var(--ws-text-muted)]">
          {t(
            'nearby.pickLocationHint',
            'Search an address, click on the map, or use your location to place the red marker.'
          )}
        </p>
      )}

      {/* Optional Collapsed Manual Coordinates (Advanced Location) */}
      {!hideAdvanced ? (
      <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)]">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
        >
          <span>{t('nearby.advancedLocation', 'Advanced Location (manual coordinates)')}</span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-[180ms]',
              showAdvanced && 'rotate-180'
            )}
            aria-hidden="true"
          />
        </button>

        {showAdvanced ? (
          <div className="grid gap-3 border-t border-[var(--ws-border-subtle)] p-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--ws-text-secondary)]">
              {t('nearby.latitude', 'Latitude')}
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                value={latitude}
                onChange={(e) => onManualCoordinateChange?.('latitude', e.target.value)}
                placeholder="17.3850"
                className="rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-2 text-sm text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--ws-text-secondary)]">
              {t('nearby.longitude', 'Longitude')}
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                value={longitude}
                onChange={(e) => onManualCoordinateChange?.('longitude', e.target.value)}
                placeholder="78.4867"
                className="rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-2 text-sm text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
              />
            </label>
          </div>
        ) : null}
      </div>
      ) : null}
    </div>
  );
}
