/**
 * Static reference centroids for ISO 3166-1 alpha-2 country codes.
 * Used STRICTLY to position country-level aggregate count bubbles when a country's
 * published jobs lack individual lat/lng worksite coordinates.
 * NEVER used to fabricate coordinates for individual job listings.
 */

export const COUNTRY_CENTROIDS = {
  AE: [23.4241, 53.8478],
  AR: [-38.4161, -63.6167],
  AT: [47.5162, 14.5501],
  AU: [-25.2744, 133.7751],
  BD: [23.685, 90.3563],
  BE: [50.5039, 4.4699],
  BH: [26.0667, 50.5577],
  BR: [-14.235, -51.9253],
  BT: [27.5142, 90.4336],
  CA: [56.1304, -106.3468],
  CH: [46.8182, 8.2275],
  CL: [-35.6751, -71.543],
  CN: [35.8617, 104.1954],
  CO: [4.5709, -74.2973],
  CZ: [49.8175, 15.473],
  DE: [51.1657, 10.4515],
  DK: [56.2639, 9.5018],
  EG: [26.8206, 30.8025],
  ES: [40.4637, -3.7492],
  ET: [9.145, 40.4897],
  FI: [61.9241, 25.7482],
  FR: [46.2276, 2.2137],
  GB: [55.3781, -3.436],
  GH: [7.9465, -1.0232],
  GR: [39.0742, 21.8243],
  HK: [22.3193, 114.1694],
  HU: [47.1625, 19.5033],
  ID: [-0.7893, 113.9213],
  IE: [53.1424, -7.6921],
  IL: [31.0461, 34.8516],
  IN: [20.5937, 78.9629],
  IT: [41.8719, 12.5674],
  JP: [36.2048, 138.2529],
  KE: [-0.0236, 37.9062],
  KR: [35.9078, 127.7669],
  KW: [29.3117, 47.4818],
  LK: [7.8731, 80.7718],
  MA: [31.7917, -7.0926],
  MX: [23.6345, -102.5528],
  MY: [4.2105, 101.9758],
  NG: [9.082, 8.6753],
  NL: [52.1326, 5.2913],
  NO: [60.472, 8.4689],
  NP: [28.3949, 84.124],
  NZ: [-40.9006, 174.886],
  OM: [21.4735, 55.9754],
  PE: [-9.19, -75.0152],
  PH: [12.8797, 121.774],
  PK: [30.3753, 69.3451],
  PL: [51.9194, 19.1451],
  PT: [39.3999, -8.2245],
  QA: [25.3548, 51.1839],
  RO: [45.9432, 24.9668],
  RU: [61.524, 105.3188],
  SA: [23.8859, 45.0792],
  SE: [60.1282, 18.6435],
  SG: [1.3521, 103.8198],
  TH: [15.87, 100.9925],
  TR: [38.9637, 35.2433],
  TW: [23.6978, 120.9605],
  TZ: [-6.369, 34.8888],
  UA: [48.3794, 31.1656],
  UG: [1.3733, 32.2903],
  US: [37.0902, -95.7129],
  VN: [14.0583, 108.2772],
  ZA: [-30.5595, 22.9375],
};

export function getCountryCentroid(countryCode) {
  if (!countryCode || typeof countryCode !== 'string') return null;
  const code = countryCode.trim().toUpperCase();
  const coords = COUNTRY_CENTROIDS[code];
  return coords ? { lat: coords[0], lng: coords[1] } : null;
}

/**
 * Compact numeric label for worldwide job aggregate bubbles (e.g. 44000 -> "44K", 1250 -> "1.3K").
 * Uses genuine integer counts returned by the database.
 */
export function formatCompactJobCount(rawCount) {
  const n = Number(rawCount);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return m >= 10 ? `${Math.round(m)}M` : `${Number(m.toFixed(1))}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return k >= 10 ? `${Math.round(k)}K` : `${Number(k.toFixed(1))}K`;
  }
  return String(Math.round(n));
}
