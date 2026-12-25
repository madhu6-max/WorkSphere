import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { formatEnumLabel } from '../../../shared/utils/formatters';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import {
  DEFAULT_NEARBY_RADIUS_KM,
  NEARBY_RADIUS_OPTIONS,
  findNearbyJobs,
} from '../../recruitment-contact/services/recruitmentContactService';

export function NearbyJobsPanel({ onClose }) {
  const { t } = useLanguage();
  const [coordinates, setCoordinates] = useState({ latitude: '', longitude: '' });
  const [radius, setRadius] = useState(DEFAULT_NEARBY_RADIUS_KM);
  const [results, setResults] = useState(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  useEffect(() => () => { generation.current += 1; }, []);
  async function search(nextPage = 1, coords = coordinates, km = radius) {
    const current = ++generation.current;
    setBusy(true); setError(''); setResults(null);
    try {
      const data = await findNearbyJobs({ ...coords, radius: km, page: nextPage });
      if (current === generation.current) { setResults(data); setPage(nextPage); }
    } catch (err) {
      if (current === generation.current) setError(err.message || t('nearby.searchFailed', 'Search failed.'));
    } finally { if (current === generation.current) setBusy(false); }
  }
  function locate() {
    if (!navigator.geolocation) {
      setError(t('nearby.locationUnavailable', 'Location is unavailable. Enter coordinates manually.'));
      return;
    }
    const current = ++generation.current;
    setBusy(true); setError(''); setResults(null);
    navigator.geolocation.getCurrentPosition(position => {
      if (current !== generation.current) return;
      const coords = { latitude: position.coords.latitude.toFixed(3), longitude: position.coords.longitude.toFixed(3) };
      setCoordinates(coords); search(1, coords, radius);
    }, () => {
      if (current !== generation.current) return;
      setBusy(false);
      setError(t('nearby.locationDenied', 'Location permission was not available. Enter coordinates manually.'));
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }
  function changeCoordinate(name, value) {
    generation.current += 1; setBusy(false); setResults(null); setError('');
    setCoordinates(previous => ({ ...previous, [name]: value }));
  }
  return <Card padding="md" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold text-[var(--ws-text)]">{t('nearby.title', 'Nearby Jobs')}</h2>
      <Button size="sm" variant="ghost" onClick={onClose}>{t('nearby.close', 'Close')}</Button>
    </div>
    <p className="text-sm text-[var(--ws-text-muted)]">
      {t(
        'nearby.desc',
        'Find available on-site and hybrid jobs within 500 km, in any category. Distances are straight-line estimates. Only jobs with saved coordinates are shown; your approximate coordinates are used for this search and are not saved by WORKSPHERE.'
      )}
    </p>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" leftIcon={MapPin} disabled={busy} onClick={locate}>
        {t('nearby.useLocation', 'Use my location')}
      </Button>
      <label className="text-sm flex items-center gap-2">
        {t('nearby.radius', 'Radius')}
        <select className="rounded border p-2 bg-[var(--ws-surface)]" value={radius} disabled={busy} onChange={e => { setRadius(Number(e.target.value)); setResults(null); }}>
          {NEARBY_RADIUS_OPTIONS.map(km => (
            <option key={km} value={km}>
              {t('nearby.km', '{km} km', { km })}
            </option>
          ))}
        </select>
      </label>
    </div>
    <form onSubmit={e => { e.preventDefault(); search(); }} className="flex flex-wrap items-end gap-2">
      <label className="text-xs flex flex-col gap-1">
        {t('nearby.latitude', 'Latitude')}
        <input type="number" step="any" min="-90" max="90" required value={coordinates.latitude} onChange={e=>changeCoordinate('latitude',e.target.value)} className="rounded border p-2 bg-[var(--ws-surface)]"/>
      </label>
      <label className="text-xs flex flex-col gap-1">
        {t('nearby.longitude', 'Longitude')}
        <input type="number" step="any" min="-180" max="180" required value={coordinates.longitude} onChange={e=>changeCoordinate('longitude',e.target.value)} className="rounded border p-2 bg-[var(--ws-surface)]"/>
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        {t('nearby.findBtn', 'Find nearby jobs')}
      </Button>
    </form>
    {busy && <p role="status">{t('nearby.searching', 'Searching nearby jobs…')}</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {results && <div className="space-y-2">
      <p className="text-sm font-medium">
        {t('nearby.resultsSummary', '{total} available jobs within {radius} km', {
          total: results.total,
          radius,
        })}
      </p>
      {results.jobs.length === 0 && (
        <p className="text-sm">
          {t('nearby.noResults', 'No geolocated jobs were found in this radius.')}
        </p>
      )}
      {results.jobs.map(job => <div key={job.id} className="flex flex-wrap justify-between gap-2 border-t border-[var(--ws-border-subtle)] py-3">
        <div><Link className="font-semibold text-[var(--ws-accent-text)] hover:underline" to={'/jobs/'+job.id}>{job.title}</Link>
          <p className="text-xs text-[var(--ws-text-muted)]">
            {[job.city, job.state_region, job.country_code, job.employment_type ? formatEnumLabel(job.employment_type, t) : ''].filter(Boolean).join(' · ')} ·{' '}
            {t('nearby.openings', '{count} openings', { count: job.open_vacancies })}
          </p>
        </div>
        <span className="text-sm font-semibold">
          {t('nearby.km', '{km} km', { km: Number(job.distance_km).toFixed(1) })}
        </span>
      </div>)}
      <div className="flex justify-between">
        <Button size="sm" variant="outline" disabled={page<=1||busy} onClick={()=>search(page-1)}>
          {t('common.previous', 'Previous')}
        </Button>
        <Button size="sm" variant="outline" disabled={page*20>=results.total||busy} onClick={()=>search(page+1)}>
          {t('common.next', 'Next')}
        </Button>
      </div>
    </div>}
  </Card>;
}
