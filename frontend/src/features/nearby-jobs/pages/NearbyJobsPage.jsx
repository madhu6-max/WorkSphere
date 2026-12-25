import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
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
import { formatEnumLabel, formatSalaryRange } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { LocationPicker } from '../components/LocationPicker';

/**
 * Dedicated Nearby Jobs Workspace (/jobs/nearby):
 * Interactive Geoapify + Leaflet map with draggable red location marker,
 * address autocomplete, optional manual coordinates, 5–500 km radius search,
 * and synchronized live job results from Supabase `find_nearby_jobs`.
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
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const generationRef = useRef(0);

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

  useEffect(() => () => {
    generationRef.current += 1;
  }, []);

  const runSearch = useCallback(
    async (latVal, lngVal, radiusVal, nextPage = 1) => {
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
      setBusy(true);
      setError('');
      try {
        const data = await findNearbyJobs({
          latitude: latVal,
          longitude: lngVal,
          radius: radiusVal,
          page: nextPage,
        });
        if (currentGen === generationRef.current) {
          setResults(data);
          setPage(nextPage);
        }
      } catch (err) {
        if (currentGen === generationRef.current) {
          setResults(null);
          setError(err?.message || t('nearby.searchFailed', 'Search failed.'));
        }
      } finally {
        if (currentGen === generationRef.current) {
          setBusy(false);
        }
      }
    },
    [t]
  );

  const handleLocationChanged = useCallback(
    ({ latitude: nextLat, longitude: nextLng, formatted, source }) => {
      setLatitude(String(nextLat));
      setLongitude(String(nextLng));
      if (formatted !== undefined) setAddressLabel(formatted);
      setError('');
      if (source === 'autocomplete' || source === 'map-click' || source === 'marker-drag') {
        runSearch(nextLat, nextLng, radius, 1);
      }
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
      runSearch(latitude, longitude, nextRadius, 1);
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
        runSearch(lat, lng, radius, 1);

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

  const handleToggleSave = async (jobId) => {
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
  };

  const totalPages = results ? Math.max(1, Math.ceil(results.total / 20)) : 1;

  return (
    <div className="space-y-5">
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
              onClick={() => runSearch(latitude, longitude, radius, 1)}
            >
              {t('nearby.findBtn', 'Find nearby jobs')}
            </Button>
          </div>
        }
      />

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3.5 text-xs text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {/* Side-by-side desktop layout, stacked mobile */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <Card padding="md" className="space-y-3">
            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              radiusKm={radius}
              showRadius
              jobs={results?.jobs || []}
              selectedJobId={selectedJobId}
              addressLabel={addressLabel}
              onChangeLocation={handleLocationChanged}
              onSelectJob={(jobId, opts) => {
                setSelectedJobId(jobId);
                if (opts?.navigate) navigate(`/jobs/${jobId}`);
              }}
              onManualCoordinateChange={handleManualCoordinateChange}
              mapHeightClass="h-[380px] sm:h-[460px]"
            />
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--ws-text-muted)]">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
              <span>
                {t(
                  'nearby.privacyDisclosure',
                  'Privacy: Your coordinates are never permanently saved by WORKSPHERE. Map tiles and address lookup use Geoapify / OpenStreetMap.'
                )}
              </span>
            </p>
          </Card>
        </div>

        <div className="space-y-3 lg:col-span-5">
          <Card padding="md" className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-2.5">
              <h2 className="text-sm font-semibold text-[var(--ws-text)]">
                {results
                  ? t('nearby.resultsSummary', '{total} available jobs within {radius} km', {
                      total: results.total,
                      radius,
                    })
                  : t('nearby.resultsHeading', 'Nearby Job Results')}
              </h2>
              {results ? (
                <Badge variant="neutral">
                  {t('nearby.sortedByDistance', 'Nearest first')}
                </Badge>
              ) : null}
            </div>

            {busy ? (
              <div role="status" className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--ws-text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t('nearby.searching', 'Searching nearby jobs…')}
              </div>
            ) : !results ? (
              <EmptyState
                icon={MapPin}
                title={t('nearby.awaitingLocationTitle', 'Choose a location to start')}
                description={t(
                  'nearby.awaitingLocationDesc',
                  'Click Use my location, search an address, or click anywhere on the map to discover jobs within up to 500 km.'
                )}
              />
            ) : results.jobs.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title={t('nearby.noResultsTitle', 'No nearby jobs found')}
                description={t(
                  'nearby.noResults',
                  'No geolocated jobs were found in this radius. Try expanding the radius up to 500 km or picking another area.'
                )}
              />
            ) : (
              <div className="space-y-3">
                <ul className="divide-y divide-[var(--ws-border-subtle)]">
                  {results.jobs.map((job) => {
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
                        className={`space-y-2 py-3 first:pt-0 last:pb-0 transition-colors ${
                          isSelected ? 'rounded-lg bg-[var(--ws-surface-subtle)] px-2 -mx-2' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              to={`/jobs/${job.id}`}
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
                          <Link to={`/jobs/${job.id}`}>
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
                            onClick={() => handleToggleSave(job.id)}
                          >
                            {isSaved
                              ? t('buttons.saved', 'Saved')
                              : t('buttons.save', 'Save')}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {totalPages > 1 ? (
                  <div className="flex items-center justify-between border-t border-[var(--ws-border-subtle)] pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={ChevronLeft}
                      disabled={page <= 1 || busy}
                      onClick={() => runSearch(latitude, longitude, radius, page - 1)}
                    >
                      {t('common.previous', 'Previous')}
                    </Button>
                    <span className="text-xs text-[var(--ws-text-muted)]">
                      {page} / {totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      rightIcon={ChevronRight}
                      disabled={page >= totalPages || busy}
                      onClick={() => runSearch(latitude, longitude, radius, page + 1)}
                    >
                      {t('common.next', 'Next')}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
