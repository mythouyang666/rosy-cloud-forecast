import { ecCloudFraction } from "./ec-cloud.mjs";
// Match the Open-Meteo ECMWF point API: interpolate stored 3-hour fields to
// output hours, derive absent pressure-level cloud from hourly RH, and only
// then linearly blend those hourly outputs to the requested solar-event time.
const HOUR = 3600;
const metadata = new Map();
function fieldMeta(key) {
  let value = metadata.get(key);
  if (value) return value;
  const level = /_(\d+)hPa$/.exec(key);
  const p = level ? Number(level[1]) : 0;
  const derived = p > 0 && key.startsWith("cloud_cover_");
  const humidity = key.startsWith("relative_humidity_") || derived;
  const isPercent = humidity || key.startsWith("cloud_cover");
  const scale = humidity
    ? 0.2 + 0.8 * Math.min(p / 800, 1)
    : key.startsWith("geopotential_height_")
      ? 0.05 + 0.95 * Math.min(p / 500, 1)
      : key.startsWith("temperature_")
        ? 2 + 8 * Math.max(0, Math.min(1, (p - 300) / 700))
        : 1;
  value = {
    source: derived ? "relative_humidity_" + p + "hPa" : key,
    scale,
    isPercent,
    cloudPressure: derived ? p : 0,
  };
  metadata.set(key, value);
  return value;
}
function cubic(A, B, C, D, t) {
  return (
    B +
    0.5 *
      t *
      (C - A + t * (2 * A - 5 * B + 4 * C - D + t * (3 * (B - C) + D - A)))
  );
}
function hourlyReader(product, hour, i) {
  const { times, maps } = product;
  const j = times.findLastIndex((t) => t <= hour);
  if (j < 0 || hour > times.at(-1)) return () => NaN;
  const k = Math.min(j + 1, times.length - 1);
  const t = k === j ? 0 : (hour - times[j]) / (times[k] - times[j]);
  const a = maps[Math.max(0, j - 1)].fields,
    b = maps[j].fields,
    c = maps[k].fields,
    d = maps[Math.min(k + 1, times.length - 1)].fields;
  return (key) => {
    const meta = fieldMeta(key);
    const B = b[meta.source]?.[i];
    if (!Number.isFinite(B)) return NaN;
    let x = B;
    if (t !== 0) {
      const C = c[meta.source]?.[i],
        A = a[meta.source]?.[i],
        D = d[meta.source]?.[i];
      if (!Number.isFinite(C)) return NaN;
      x = cubic(
        Number.isFinite(A) ? A : B,
        B,
        C,
        Number.isFinite(D) ? D : C,
        t,
      );
      x = Math.round(x * meta.scale) / meta.scale;
    }
    if (meta.isPercent) x = Math.max(0, Math.min(100, x));
    if (meta.cloudPressure)
      x = 100 * ecCloudFraction(x / 100, meta.cloudPressure);
    // Public JSON rounds cloud and RH to an integer percentage per output hour.
    return meta.isPercent ? Math.round(x) : x;
  };
}
export function ecSpatialAt(product, lat, lon, time) {
  const slice = product.maps[0],
    i = Math.round((lon - slice.west) / slice.dx),
    j = Math.round((lat - slice.south) / slice.dy);
  if (i < 0 || j < 0 || i >= slice.nx || j >= slice.ny) return () => NaN;
  const before = Math.floor(time / HOUR) * HOUR,
    after = Math.ceil(time / HOUR) * HOUR;
  const left = hourlyReader(product, before, j * slice.nx + i);
  if (before === after) return left;
  const right = hourlyReader(product, after, j * slice.nx + i),
    weight = (time - before) / HOUR;
  return (key) => {
    const a = left(key),
      b = right(key);
    return a + (b - a) * weight;
  };
}
