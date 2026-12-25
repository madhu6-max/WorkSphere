import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Briefcase,
  ChevronRight,
  ExternalLink,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { fetchSavedJobIds, saveJob, unsaveJob } from '../../jobs/services/jobService';
import {
  DEFAULT_NEARBY_RADIUS_KM,
  NEARBY_RADIUS_OPTIONS,
  findNearbyJobs,
} from '../../recruitment-contact/services/recruitmentContactService';
import { reverseGeocodeGeoapify } from '../services/geoapifyService';
import { createJobsRealtimeSubscription } from '../../jobs/services/jobsRealtimeService';
import { formatEnumLabel, formatSalaryRange } from '../../../shared/utils/formatters';
import { cn } from '../../../shared/utils/cn';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { LocationPicker } from '../components/LocationPicker';

function ResultSkeleton() {
  return (
    <div className="space-y-3 py-2" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="animate-pulse space-y-2 rounded-lg border border-[var(--ws-border-subtle)] bg-[var(--ws-surface-subtle)] p-3"
        >
          <div className="flex justify-between gap-2">
            <div className="h-4 w-2/3 rounded bg-[var(--ws-border)]" />
            <div className="h-4 w-14 rounded-full bg-[var(--ws-border)]" />
          </div>
          <div className="h-3 w-1/2 rounded bg-[var(--ws-border)]" />
          <div className="flex gap-2">
            <div className="h-5 w-16 rounded-full bg-[var(--ws-border)]" />
            <div className="h-5 w-20 rounded-full bg-[var(--ws-border)]" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Dedicated Nearby Jobs Workspace (/jobs/nearby):
 * Interactive Geoapify + Leaflet map-first discovery with marker clustering,
 * collapsible results panel, mobile Map/List switcher, Explore This Area,
 * Save-in-popup, Load More incremental browsing, and 5–500 km radius search.
 */
export function NearbyJobsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const userId = user?.id;

  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [addressLabel, setAddressLabel] = useState('');
  const [radius, setRadius] = useState(DEFAULT_NEARBY_RADIUS_KM);
  const [page, setPage] = useState(1);
  const [results, setResults] = useState(null);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [savedIds, setSavedIds] = useState(() => new Set());
  const [savingMap, setSavingMap] = useState({});
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [isResultsCollapsed, setIsResultsCollapsed] = useState(false);
  const [mobileView, setMobileView] = useState('map');
  const [loadedWorkFilter, setLoadedWorkFilter] = useState('ALL');
  const [loadedTypeFilter, setLoadedTypeFilter] = useState('ALL');
  const generationRef = useRef(0);
  const liveSearchStateRef = useRef({ latitude: '', longitude: '', radius: DEFAULT_NEARBY_RADIUS_KM, runSearch: null });

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    fetchSavedJobIds(userId)
      .then((ids) => {
        if (active) setSavedIds(new Set(ids));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(
    () => () => {
      generationRef.current += 1;
    },
    []
  );

  // Real-time updates: silently refresh active Nearby Jobs search without resetting marker/radius
  useEffect(() => {
    return createJobsRealtimeSubscription({
      channelName: `worksphere-nearby-jobs-sync-${userId || 'guest'}`,
      onJobsChanged: () => {
        const cur = liveSearchStateRef.current;
        if (cur.latitude !== '' && cur.longitude !== '' && cur.runSearch) {
          cur.runSearch(cur.latitude, cur.longitude, cur.radius, 1, { append: false, silent: true });
        }
      },
    });
  }, [userId]);

  const runSearch = useCallback(
    async (latVal, lngVal, radiusVal, nextPage = 1, { append = false, silent = false } = {}) => {
      if (
        latVal === '' ||
        lngVal === '' ||
        latVal == null ||
        lngVal == null ||
        !Number.isFinite(Number(latVal)) ||
        !Number.isFinite(Number(lngVal))
      ) {
        setError(
          t(
            'nearby.selectLocationFirst',
            'Select a location on the map, search an address, or click Use my location first.'
          )
        );
        return;
      }

      const currentGen = ++generationRef.current;
      if (append) {
        setLoadingMore(true);
      } else if (!silent) {
        setBusy(true);
        setLoadedWorkFilter('ALL');
        setLoadedTypeFilter('ALL');
      }
      setError('');

      try {
        const data = await findNearbyJobs({
          latitude: latVal,
          longitude: lngVal,
          radius: radiusVal,
          page: nextPage,
        });
        if (currentGen === generationRef.current) {
          setResults((prev) => {
            if (!append || !prev) return data;
            const seen = new Set((prev.jobs || []).map((j) => j.id));
            const merged = [...(prev.jobs || [])];
            for (const item of data.jobs || []) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                merged.push(item);
              }
            }
            return { total: data.total, jobs: merged };
          });
          setPage(nextPage);
        }
      } catch (err) {
        if (currentGen === generationRef.current) {
          if (!append) setResults(null);
          setError(err?.message || t('nearby.searchFailed', 'Search failed.'));
        }
      } finally {
        if (currentGen === generationRef.current) {
          setBusy(false);
          setLoadingMore(false);
        }
      }
    },
    [t]
  );

  useEffect(() => {
    liveSearchStateRef.current = { latitude, longitude, radius, runSearch };
  }, [latitude, longitude, radius, runSearch]);

  const handleLocationChanged = useCallback(
    ({ latitude: nextLat, longitude: nextLng, formatted, source }) => {
      setLatitude(String(nextLat));
      setLongitude(String(nextLng));
      if (formatted !== undefined) setAddressLabel(formatted);
      setError('');
      if (source === 'autocomplete' || source === 'map-click' || source === 'marker-drag') {
        runSearch(nextLat, nextLng, radius, 1, { append: false });
      }
    },
    [radius, runSearch]
  );

  const handleExploreArea = useCallback(
    ({ latitude: nextLat, longitude: nextLng }) => {
      setLatitude(String(nextLat));
      setLongitude(String(nextLng));
      setAddressLabel('');
      runSearch(nextLat, nextLng, radius, 1, { append: false });
      reverseGeocodeGeoapify(nextLat, nextLng)
        .then((place) => {
          if (place?.formatted) setAddressLabel(place.formatted);
        })
        .catch(() => {});
    },
    [radius, runSearch]
  );

  const handleManualCoordinateChange = (name, value) => {
    if (name === 'latitude') setLatitude(value);
    if (name === 'longitude') setLongitude(value);
    setAddressLabel('');
    setResults(null);
    setError('');
  };

  const handleRadiusChange = (nextRadius) => {
    setRadius(nextRadius);
    setPage(1);
    if (latitude !== '' && longitude !== '') {
      runSearch(latitude, longitude, nextRadius, 1, { append: false });
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setError(
        t(
          'nearby.locationUnavailable',
          'Location is unavailable. Select a point on the map or enter coordinates manually.'
        )
      );
      return;
    }

    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setLatitude(String(lat));
        setLongitude(String(lng));
        setLocating(false);
        runSearch(lat, lng, radius, 1, { append: false });

        const place = await reverseGeocodeGeoapify(lat, lng).catch(() => null);
        if (place?.formatted) setAddressLabel(place.formatted);
      },
      () => {
        setLocating(false);
        setError(
          t(
            'nearby.locationDenied',
            'Location permission was denied. You can search an address or click on the map instead.'
          )
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleToggleSave = useCallback(
    async (jobId) => {
      if (!userId) return;
      const isCurrentlySaved = savedIds.has(jobId);
      setSavingMap((prev) => ({ ...prev, [jobId]: true }));
      try {
        if (isCurrentlySaved) {
          await unsaveJob(userId, jobId);
          setSavedIds((prev) => {
            const next = new Set(prev);
            next.delete(jobId);
            return next;
          });
        } else {
          await saveJob(userId, jobId);
          setSavedIds((prev) => new Set(prev).add(jobId));
        }
      } catch (err) {
        setError(err?.message || t('nearby.saveError', 'Unable to update saved job.'));
      } finally {
        setSavingMap((prev) => ({ ...prev, [jobId]: false }));
      }
    },
    [savedIds, t, userId]
  );

  const visibleJobs = useMemo(() => {
    const raw = results?.jobs || [];
    return raw.filter((job) => {
      if (loadedWorkFilter !== 'ALL' && job.work_mode !== loadedWorkFilter) return false;
      if (loadedTypeFilter !== 'ALL' && job.employment_type !== loadedTypeFilter) return false;
      return true;
    });
  }, [results, loadedWorkFilter, loadedTypeFilter]);

  const loadedCount = results?.jobs?.length || 0;
  const totalCount = results?.total || 0;
  const hasMore = Boolean(results && loadedCount < totalCount);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nearby.title', 'Nearby Jobs')}
        description={t(
          'nearby.workspaceSubtitle',
          'Explore genuine on-site and hybrid jobs up to 500 km around your chosen location. Distances are straight-line estimates.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={locating ? Loader2 : Navigation}
              disabled={locating || busy}
              onClick={handleUseMyLocation}
            >
              {t('nearby.useLocation', 'Use my location')}
            </Button>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--ws-text-secondary)]">
              <span>{t('nearby.radius', 'Radius')}</span>
              <select
                value={radius}
                disabled={busy}
                onChange={(e) => handleRadiusChange(Number(e.target.value))}
                aria-label={t('nearby.radius', 'Radius')}
                className="rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
              >
                {NEARBY_RADIUS_OPTIONS.map((km) => (
                  <option key={km} value={km}>
                    {t('nearby.km', '{km} km', { km })}
                  </option>
                ))}
              </select>
            </label>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || latitude === '' || longitude === ''}
              onClick={() => runSearch(latitude, longitude, radius, 1, { append: false })}
            >
              {t('nearby.findBtn', 'Find nearby jobs')}
            </Button>

            <button
              type="button"
              data-toggle-results-panel
              onClick={() => setIsResultsCollapsed((v) => !v)}
              aria-expanded={!isResultsCollapsed}
              aria-label={
                isResultsCollapsed
                  ? t('nearby.showResultsPanel', 'Show results panel')
                  : t('nearby.hideResultsPanel', 'Collapse results panel')
              }
              title={
                isResultsCollapsed
                  ? t('nearby.showResultsPanel', 'Show results panel')
                  : t('nearby.hideResultsPanel', 'Collapse results panel')
              }
              className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ws-text-secondary)] transition-colors hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
            >
              {isResultsCollapsed ? (
                <>
                  <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('nearby.showResultsShort', 'Show list')}</span>
                </>
              ) : (
                <>
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('nearby.hideResultsShort', 'Hide list')}</span>
                </>
              )}
            </button>
          </div>
        }
      />

      {/* Mobile Map / List Switcher */}
      <div
        role="tablist"
        aria-label={t('nearby.viewSwitcherAria', 'Nearby jobs view mode')}
        className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-1 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          data-mobile-tab="map"
          aria-selected={mobileView === 'map'}
          onClick={() => setMobileView('map')}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer',
            mobileView === 'map'
              ? 'bg-[var(--ws-surface)] text-[var(--ws-accent-text)] shadow-xs'
              : 'text-[var(--ws-text-muted)]'
          )}
        >
          <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {t('nearby.mapViewTab', 'Map View')}
        </button>
        <button
          type="button"
          role="tab"
          data-mobile-tab="list"
          aria-selected={mobileView === 'list'}
          onClick={() => setMobileView('list')}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer',
            mobileView === 'list'
              ? 'bg-[var(--ws-surface)] text-[var(--ws-accent-text)] shadow-xs'
              : 'text-[var(--ws-text-muted)]'
          )}
        >
          <List className="h-3.5 w-3.5" aria-hidden="true" />
          {t('nearby.listViewTab', 'List View')}
          {results ? ` (${totalCount})` : ''}
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3.5 text-xs text-[var(--ws-danger-text)]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{error}</p>
          </div>
          {latitude !== '' && longitude !== '' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              leftIcon={RotateCcw}
              onClick={() => runSearch(latitude, longitude, radius, page, { append: false })}
            >
              {t('buttons.retry', 'Retry')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Map-first layout: desktop side-by-side (or full map when results collapsed), mobile tabbed */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div
          className={cn(
            'space-y-3 transition-all duration-[220ms] ease-out',
            isResultsCollapsed ? 'lg:col-span-12' : 'lg:col-span-7',
            mobileView === 'list' ? 'hidden lg:block' : 'block'
          )}
        >
          <Card padding="md" className="space-y-3">
            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              radiusKm={radius}
              showRadius
              jobs={visibleJobs}
              totalResultsCount={results ? totalCount : null}
              savedJobIds={savedIds}
              selectedJobId={selectedJobId}
              addressLabel={addressLabel}
              onChangeLocation={handleLocationChanged}
              onSelectJob={(jobId, opts) => {
                setSelectedJobId(jobId);
                if (opts?.navigate) navigate(`/jobs/${jobId}`);
              }}
              onToggleSaveJob={userId ? handleToggleSave : undefined}
              onExploreArea={handleExploreArea}
              onManualCoordinateChange={handleManualCoordinateChange}
              mapHeightClass="h-[380px] sm:h-[460px]"
            />
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--ws-text-muted)]">
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ws-accent-text)]"
                aria-hidden="true"
              />
              <span>
                {t(
                  'nearby.privacyDisclosure',
                  'Privacy: Your coordinates are never permanently saved by WORKSPHERE. Map tiles and address lookup use Geoapify / OpenStreetMap.'
                )}
              </span>
            </p>
          </Card>
        </div>

        {!isResultsCollapsed ? (
          <div
            data-nearby-results-panel
            className={cn(
              'space-y-3 lg:col-span-5',
              mobileView === 'map' ? 'hidden lg:block' : 'block'
            )}
          >
            <Card padding="md" className="flex max-h-[680px] flex-col space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-2.5">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--ws-text)]">
                    {results
                      ? t('nearby.resultsSummary', '{total} available jobs within {radius} km', {
                          total: totalCount,
                          radius,
                        })
                      : t('nearby.resultsHeading', 'Nearby Job Results')}
                  </h2>
                  {results && totalCount > 0 ? (
                    <p className="text-[11px] text-[var(--ws-text-muted)]">
                      {t('nearby.loadedOfTotal', 'Showing {loaded} loaded of {total} matching', {
                        loaded: loadedCount,
                        total: totalCount,
                      })}
                    </p>
                  ) : null}
                </div>
                {results ? (
                  <Badge variant="neutral">
                    {t('nearby.sortedByDistance', 'Nearest first')}
                  </Badge>
                ) : null}
              </div>

              {/* Compact filter chips for currently loaded nearby results */}
              {results && loadedCount > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <select
                    value={loadedWorkFilter}
                    onChange={(e) => setLoadedWorkFilter(e.target.value)}
                    aria-label={t('jobs.workModeLabel', 'Work Mode')}
                    className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2 py-1 text-[11px] font-medium text-[var(--ws-text-secondary)]"
                  >
                    <option value="ALL">{t('jobs.anyWorkMode', 'Any work mode')}</option>
                    <option value="ONSITE">{formatEnumLabel('ONSITE', t)}</option>
                    <option value="HYBRID">{formatEnumLabel('HYBRID', t)}</option>
                  </select>
                  <select
                    value={loadedTypeFilter}
                    onChange={(e) => setLoadedTypeFilter(e.target.value)}
                    aria-label={t('jobs.employmentTypeLabel', 'Employment Type')}
                    className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2 py-1 text-[11px] font-medium text-[var(--ws-text-secondary)]"
                  >
                    <option value="ALL">{t('jobs.anyEmploymentType', 'Any employment type')}</option>
                    <option value="FULL_TIME">{formatEnumLabel('FULL_TIME', t)}</option>
                    <option value="PART_TIME">{formatEnumLabel('PART_TIME', t)}</option>
                    <option value="CONTRACT">{formatEnumLabel('CONTRACT', t)}</option>
                    <option value="DAILY_WAGE">{formatEnumLabel('DAILY_WAGE', t)}</option>
                    <option value="INTERNSHIP">{formatEnumLabel('INTERNSHIP', t)}</option>
                  </select>
                </div>
              ) : null}

              <div className="min-h-0 flex-1 overflow-y-auto pe-1">
                {busy ? (
                  <ResultSkeleton />
                ) : !results ? (
                  <EmptyState
                    icon={MapPin}
                    title={t('nearby.awaitingLocationTitle', 'Choose a location to start')}
                    description={t(
                      'nearby.awaitingLocationDesc',
                      'Click Use my location, search an address, or click anywhere on the map to discover jobs within up to 500 km.'
                    )}
                  />
                ) : visibleJobs.length === 0 ? (
                  <EmptyState
                    icon={Briefcase}
                    title={t('nearby.noResultsTitle', 'No nearby jobs found')}
                    description={
                      loadedCount > 0
                        ? t(
                            'nearby.noLoadedMatches',
                            'None of the currently loaded jobs match those quick filters.'
                          )
                        : t(
                            'nearby.noResults',
                            'No geolocated jobs were found in this radius. Try expanding the radius up to 500 km or picking another area.'
                          )
                    }
                  />
                ) : (
                  <ul className="divide-y divide-[var(--ws-border-subtle)]">
                    {visibleJobs.map((job) => {
                      const isSaved = savedIds.has(job.id);
                      const isSelected = selectedJobId === job.id;
                      const salaryText =
                        job.salary_min || job.salary_max
                          ? formatSalaryRange({
                              salaryMin: job.salary_min,
                              salaryMax: job.salary_max,
                              currencyCode: job.currency_code,
                              paymentFrequency: job.payment_frequency,
                            })
                          : '';
                      const locText = [job.locality, job.city, job.state_region, job.country_code]
                        .filter(Boolean)
                        .join(', ');

                      return (
                        <li
                          key={job.id}
                          onMouseEnter={() => setSelectedJobId(job.id)}
                          onClick={() => setSelectedJobId(job.id)}
                          className={cn(
                            'space-y-2 py-3 first:pt-0 last:pb-0 transition-colors duration-[150ms] cursor-pointer',
                            isSelected
                              ? 'rounded-lg bg-[var(--ws-accent-subtle)]/55 px-2.5 -mx-1'
                              : 'hover:bg-[var(--ws-surface-subtle)]/60'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <Link
                                to={`/jobs/${job.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-sm font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                              >
                                {job.title}
                              </Link>
                              {locText ? (
                                <p className="mt-0.5 truncate text-xs text-[var(--ws-text-muted)]">
                                  {locText}
                                </p>
                              ) : null}
                            </div>
                            <Badge variant="info" className="shrink-0">
                              {t('nearby.km', '{km} km', { km: Number(job.distance_km).toFixed(1) })}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {job.employment_type ? (
                              <Badge variant="neutral">{formatEnumLabel(job.employment_type, t)}</Badge>
                            ) : null}
                            {job.work_mode ? (
                              <Badge variant="neutral">{formatEnumLabel(job.work_mode, t)}</Badge>
                            ) : null}
                            {salaryText ? (
                              <span className="font-semibold text-[var(--ws-text)]">{salaryText}</span>
                            ) : null}
                            <span className="text-[var(--ws-text-muted)]">
                              {t('nearby.openings', '{count} openings', { count: job.open_vacancies })}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <Link to={`/jobs/${job.id}`} onClick={(e) => e.stopPropagation()}>
                              <Button variant="primary" size="sm" rightIcon={ExternalLink}>
                                {t('nearby.viewJob', 'View Job')}
                              </Button>
                            </Link>
                            <Button
                              type="button"
                              variant={isSaved ? 'secondary' : 'outline'}
                              size="sm"
                              leftIcon={Bookmark}
                              disabled={Boolean(savingMap[job.id])}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleSave(job.id);
                              }}
                            >
                              {isSaved ? t('buttons.saved', 'Saved') : t('buttons.save', 'Save')}
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {hasMore ? (
                <div className="border-t border-[var(--ws-border-subtle)] pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={loadingMore || busy}
                    leftIcon={loadingMore ? Loader2 : ChevronRight}
                    onClick={() => runSearch(latitude, longitude, radius, page + 1, { append: true })}
                  >
                    {loadingMore
                      ? t('nearby.loadingMore', 'Loading more jobs...')
                      : t('nearby.loadMore', 'Load more jobs ({remaining} remaining)', {
                          remaining: Math.max(0, totalCount - loadedCount),
                        })}
                  </Button>
                </div>
              ) : null}
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  );
}
