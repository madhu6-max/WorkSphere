/**
 * Pure, zero-dependency pixel-proximity marker clustering helper for Leaflet.
 * Groups only genuine geolocated job records passed in — never invents counts or coordinates.
 */

export function clusterJobsByPixel(jobs, projectFn, radiusPx = 48) {
  const valid = [];
  for (const job of Array.isArray(jobs) ? jobs : []) {
    const lat = Number(job?.latitude);
    const lng = Number(job?.longitude);
    if (
      job?.latitude == null ||
      job?.longitude == null ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      continue;
    }
    const point = projectFn(lat, lng);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    valid.push({ job, lat, lng, x: point.x, y: point.y });
  }

  const r2 = radiusPx * radiusPx;
  const clusters = [];

  for (const item of valid) {
    let matched = null;
    for (const cluster of clusters) {
      const dx = item.x - cluster.x;
      const dy = item.y - cluster.y;
      if (dx * dx + dy * dy <= r2) {
        matched = cluster;
        break;
      }
    }

    if (matched) {
      const n = matched.items.length;
      matched.x = (matched.x * n + item.x) / (n + 1);
      matched.y = (matched.y * n + item.y) / (n + 1);
      matched.lat = (matched.lat * n + item.lat) / (n + 1);
      matched.lng = (matched.lng * n + item.lng) / (n + 1);
      matched.items.push(item);
    } else {
      clusters.push({
        x: item.x,
        y: item.y,
        lat: item.lat,
        lng: item.lng,
        items: [item],
      });
    }
  }

  return clusters.map((cluster) => ({
    lat: cluster.lat,
    lng: cluster.lng,
    count: cluster.items.length,
    isCluster: cluster.items.length > 1,
    jobs: cluster.items.map((i) => i.job),
    points: cluster.items.map((i) => [i.lat, i.lng]),
  }));
}
