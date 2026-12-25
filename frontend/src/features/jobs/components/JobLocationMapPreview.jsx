import { ExternalLink, Info, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { formatJobLocation } from '../../../shared/utils/formatters';
import { haversineDistanceKm, validateCoordinates } from '../../../shared/utils/locationUtils';
import { Badge } from '../../../shared/components/common/Badge';
import { Card, CardHeader } from '../../../shared/components/common/Card';

/**
 * Projects lat (-90..90), lng (-180..180) onto a self-contained SVG coordinate canvas.
 * Requires no external tile server or API key.
 */
function projectPoint(lat, lng, bounds) {
  const spanLng = Math.max(0.2, bounds.maxLng - bounds.minLng);
  const spanLat = Math.max(0.2, bounds.maxLat - bounds.minLat);
  const x = ((lng - bounds.minLng) / spanLng) * 560 + 20;
  const y = ((bounds.maxLat - lat) / spanLat) * 180 + 20;
  return { x, y };
}

/**
 * Optional Map & Spatial Coordinate Preview component.
 * Displays real stored coordinates when present without paid mapping SDKs,
 * API keys, or fabricated coordinates.
 */
export function JobLocationMapPreview({
  jobs = [],
  referenceLat = null,
  referenceLng = null,
  title,
}) {
  const { t, language } = useLanguage();

  const plottedJobs = (jobs || [])
    .map((job) => {
      const check = validateCoordinates(job.latitude, job.longitude);
      if (!check.hasCoordinates) return null;
      const distKm = haversineDistanceKm(
        referenceLat,
        referenceLng,
        check.latitude,
        check.longitude
      );
      return {
        job,
        lat: check.latitude,
        lng: check.longitude,
        distKm,
      };
    })
    .filter(Boolean);

  if (plottedJobs.length === 0) {
    return (
      <Card padding="md" className="bg-slate-50/70">
        <div className="flex items-start gap-2.5 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <div>
            <p className="font-semibold text-slate-800">
              {t('location.mapNoCoordsTitle', 'Map Coordinates Not Provided')}
            </p>
            <p className="mt-0.5">
              {t(
                'location.mapNoCoordsDesc',
                'No job listings in the current selection include latitude and longitude coordinates. Coordinates are optional and never fabricated.'
              )}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const lats = plottedJobs.map((p) => p.lat);
  const lngs = plottedJobs.map((p) => p.lng);
  const refCheck = validateCoordinates(referenceLat, referenceLng);
  if (refCheck.hasCoordinates) {
    lats.push(refCheck.latitude);
    lngs.push(refCheck.longitude);
  }

  const padLat = Math.max(0.25, (Math.max(...lats) - Math.min(...lats)) * 0.25);
  const padLng = Math.max(0.25, (Math.max(...lngs) - Math.min(...lngs)) * 0.25);
  const bounds = {
    minLat: Math.max(-90, Math.min(...lats) - padLat),
    maxLat: Math.min(90, Math.max(...lats) + padLat),
    minLng: Math.max(-180, Math.min(...lngs) - padLng),
    maxLng: Math.min(180, Math.max(...lngs) + padLng),
  };

  return (
    <Card padding="md">
      <CardHeader
        title={title || t('location.mapPreviewTitle', 'Approximate Worksite Map View')}
        subtitle={t(
          'location.mapPreviewSubtitle',
          'Relative spatial view rendered from verified job area coordinates (no private street addresses exposed).'
        )}
        action={
          <Badge variant="info">
            {plottedJobs.length}{' '}
            {plottedJobs.length === 1
              ? t('location.pinSingular', 'pin')
              : t('location.pinPlural', 'pins')}
          </Badge>
        }
      />

      <div className="mt-3 grid gap-4 lg:grid-cols-12">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-[#EEF5FC] lg:col-span-7">
          <svg
            viewBox="0 0 600 220"
            className="h-52 w-full"
            role="img"
            aria-label={t('location.mapPreviewTitle', 'Approximate Worksite Map View')}
          >
            {/* Subtle coordinate grid */}
            {[55, 110, 165].map((yPos) => (
              <line
                key={`h-${yPos}`}
                x1="0"
                y1={yPos}
                x2="600"
                y2={yPos}
                stroke="#CBD5E1"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            ))}
            {[150, 300, 450].map((xPos) => (
              <line
                key={`v-${xPos}`}
                x1={xPos}
                y1="0"
                x2={xPos}
                y2="220"
                stroke="#CBD5E1"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            ))}

            {/* Reference point if supplied */}
            {refCheck.hasCoordinates ? (
              (() => {
                const refPt = projectPoint(refCheck.latitude, refCheck.longitude, bounds);
                return (
                  <g>
                    <circle cx={refPt.x} cy={refPt.y} r="7" fill="#059669" stroke="#FFFFFF" strokeWidth="2" />
                    <text
                      x={refPt.x + 10}
                      y={refPt.y + 4}
                      fontSize="10"
                      fontWeight="600"
                      fill="#065F46"
                    >
                      {t('location.referencePointLabel', 'Ref')}
                    </text>
                  </g>
                );
              })()
            ) : null}

            {/* Job pins */}
            {plottedJobs.map((item, idx) => {
              const pt = projectPoint(item.lat, item.lng, bounds);
              return (
                <g key={item.job.id}>
                  <circle cx={pt.x} cy={pt.y} r="8" fill="#0F2942" stroke="#FFFFFF" strokeWidth="2" />
                  <text
                    x={pt.x}
                    y={pt.y + 3.5}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="700"
                    fill="#FFFFFF"
                  >
                    {idx + 1}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 lg:col-span-5">
          {plottedJobs.map((item, idx) => {
            const locText = formatJobLocation(
              {
                locality: item.job.locality,
                city: item.job.city,
                stateRegion: item.job.state_region,
                countryCode: item.job.country_code,
              },
              language
            );
            const osmHref = `https://www.openstreetmap.org/?mlat=${item.lat}&mlon=${item.lng}#map=14/${item.lat}/${item.lng}`;
            return (
              <li key={item.job.id} className="space-y-1 p-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/jobs/${item.job.id}`}
                    className="font-semibold text-[#0F2942] hover:text-[#0A66C2] hover:underline"
                  >
                    #{idx + 1} · {item.job.title}
                  </Link>
                  {item.distKm !== null ? (
                    <Badge variant="success">{item.distKm} km</Badge>
                  ) : null}
                </div>
                <p className="flex items-center gap-1 text-[11px] text-slate-600">
                  <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{locText}</span>
                </p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    {item.lat}, {item.lng}
                  </span>
                  <a
                    href={osmHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#0A66C2] hover:underline"
                  >
                    <span>OpenStreetMap</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="mt-2.5 text-[11px] text-slate-500">
        {t(
          'location.mapProviderNote',
          'Interactive external map tiles and automated geocoding are optional and reserved for final provider integration.'
        )}
      </p>
    </Card>
  );
}
