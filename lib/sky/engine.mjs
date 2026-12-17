// Local tangent-plane heights include the quadratic curvature of a spherical Earth.
// All distances run along the great circle towards the Sun. Heights inside the
// transfer integrals are km above sea level, and optical depths are dimensionless.
import { fetchAtmosphere } from "./weather.mjs";

const R = 6371,
  rad = Math.PI / 180,
  clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(x, b));
export const distances = [0, 35, 85, 160, 270, 420, 620];
const grades = ["基本不烧", "微烧", "小烧", "小到中烧", "中到大烧", "大烧"];
const cuts = [0.018, 0.075, 0.15, 0.44, 0.72];
export const intensityGrades = grades.map((label, i) => ({
  label,
  min: i === 0 ? 0 : cuts[i - 1],
}));
export function grade(score) {
  return grades[cuts.filter((threshold) => score >= threshold).length];
}

export function sunAt(t, lat, lon) {
  const jd = t / 86400 + 2440587.5,
    d = jd - 2451545;
  const l = (280.46 + 0.9856474 * d) * rad,
    m = (357.528 + 0.9856003 * d) * rad;
  const lambda = l + (1.915 * Math.sin(m) + 0.02 * Math.sin(2 * m)) * rad;
  const tilt = (23.439 - 0.0000004 * d) * rad;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(lambda));
  const h = (280.46061837 + 360.98564736629 * d + lon) * rad - ra;
  const phi = lat * rad;
  const alt = Math.asin(
    clamp(
      Math.sin(phi) * Math.sin(dec) +
        Math.cos(phi) * Math.cos(dec) * Math.cos(h),
      -1,
      1,
    ),
  );
  const az =
    Math.atan2(
      Math.sin(h),
      Math.cos(h) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi),
    ) /
      rad +
    180;
  return { alt: alt / rad, az: (az + 360) % 360 };
}
export function solarEvent(place, date, event) {
  const midnight = Date.parse(date + "T00:00:00+08:00") / 1000;
  return solarCrossing(place, event, -0.833, midnight, midnight + 86400);
}

// Search one rising or setting passage. Times are UTC seconds.
export function solarCrossing(place, event, altitude, start, until) {
  let last = start,
    before = sunAt(last, place.lat, place.lon).alt - altitude;
  while (last < until) {
    const end = Math.min(last + 1200, until);
    const current = sunAt(end, place.lat, place.lon).alt - altitude;
    if (
      event === "rise" ? before <= 0 && current > 0 : before >= 0 && current < 0
    ) {
      let lo = last,
        hi = end;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2,
          above = sunAt(mid, place.lat, place.lon).alt > altitude;
        if (above === (event === "rise")) hi = mid;
        else lo = mid;
      }
      return Math.round((hi + lo) / 2);
    }
    last = end;
    before = current;
  }
  return null;
}
export function destination(place, bearing, km) {
  const phi = place.lat * rad,
    theta = bearing * rad,
    d = km / R;
  const lat = Math.asin(
    Math.sin(phi) * Math.cos(d) + Math.cos(phi) * Math.sin(d) * Math.cos(theta),
  );
  const lon =
    place.lon +
    Math.atan2(
      Math.sin(theta) * Math.sin(d) * Math.cos(phi),
      Math.cos(d) - Math.sin(phi) * Math.sin(lat),
    ) /
      rad;
  return { lat: lat / rad, lon: ((lon + 540) % 360) - 180 };
}
function layers(col) {
  const bands = [col.low, col.mid, col.high];
  // Where model cloud fractions on pressure levels are unavailable, allocate
  // the measured band cover to the moist portions of that same band.
  const terrain = col.elevation / 1000;
  const levels = col.levels
    .filter((p) => Number.isFinite(p.z) && p.z / 1000 > terrain + 0.025)
    .sort((a, b) => a.z - b.z);
  const band = (z) => (z < 2 ? 0 : z < 6 ? 1 : 2);
  const moist = levels.map((p) =>
    Number.isFinite(p.rh) ? clamp((p.rh - 0.65) / 0.3) : 0,
  );
  const peaks = bands.map((_, b) =>
    Math.max(
      0,
      ...levels.map((p, i) =>
        band(p.z / 1000 - terrain) === b ? moist[i] : 0,
      ),
    ),
  );
  const output = levels.map((p, i) => {
    const z = p.z / 1000,
      b = band(z - terrain);
    const cover = Number.isFinite(p.cloud)
      ? p.cloud
      : peaks[b] > 0
        ? (bands[b] * moist[i]) / peaks[b]
        : 0;
    const prev = i ? levels[i - 1].z / 1000 : terrain,
      next = i + 1 < levels.length ? levels[i + 1].z / 1000 : z + 0.8;
    return {
      z,
      base: Math.max(terrain + 0.025, (z + prev) / 2),
      top: (z + next) / 2,
      cover: clamp(cover),
    };
  });
  // A band-integrated cloud fraction can be nonzero between pressure levels.
  bands.forEach((cover, b) => {
    if (
      cover > 0 &&
      !output.some((l) => band(l.z - terrain) === b && l.cover > 0.01)
    ) {
      const base = terrain + [0.6, 2.8, 7.2][b],
        top = terrain + [1.3, 4.8, 9.6][b];
      output.push({ z: (base + top) / 2, base, top, cover });
    }
  });
  return output.sort((a, b) => a.z - b.z);
}
function cloudAt(c, z) {
  return c.layers.reduce(
    (m, l) => (z >= l.base && z <= l.top ? Math.max(m, l.cover) : m),
    0,
  );
}
function columnAt(cols, x) {
  let i = 0;
  while (i + 2 < cols.length && cols[i + 1].km < x) i++;
  const a = cols[i],
    b = cols[i + 1],
    w = clamp((x - a.km) / (b.km - a.km));
  const mix = (v, k) => v + (k - v) * w;
  return {
    terrain: mix(a.elevation, b.elevation) / 1000,
    aod: mix(a.aod, b.aod),
    cloud: (z) => mix(cloudAt(a, z), cloudAt(b, z)),
  };
}
function illumination(cols, target, z, angle) {
  let air = 0,
    aerosol = 0,
    cloud = 0;
  // Correct the local solar elevation for a target closer to the terminator.
  const slope = Math.tan(angle * rad + target / R);
  const step = 8;
  for (let d = step / 2; d + target <= 620; d += step) {
    const h = z + d * slope + (d * d) / (2 * R);
    const c = columnAt(cols, target + d);
    if (h < c.terrain) return 0;
    air += (Math.exp(-Math.max(0, h) / 8) * step) / 8;
    aerosol +=
      (c.aod * Math.exp(-Math.max(0, h - c.terrain) / 1.5) * step) / 1.5;
    // Effective horizontal overlap length of unresolved cloud patches.
    cloud += (-Math.log(Math.max(0.025, 1 - c.cloud(h))) * step) / 22;
    if (cloud > 8) return 0;
    if (h > 55 && d > 160) break;
  }
  const red = Math.exp(-0.049 * air - 0.8 * aerosol - cloud),
    blue = Math.exp(-0.208 * air - 1.3 * aerosol - cloud);
  return clamp((red - blue) * 2.7) * Math.sqrt(red);
}
function toEye(cols, target, layer) {
  const c = columnAt(cols, 0),
    dz = layer.base - c.terrain;
  if (target === 0) {
    const lo = cols[0].layers
      .filter((l) => l.top <= layer.base)
      .reduce((m, l) => Math.max(m, l.cover), 0);
    return (
      (1 - lo) * Math.exp(-c.aod * 0.8 * (1 - Math.exp(-Math.max(0, dz) / 1.5)))
    );
  }
  const angle = Math.atan2(dz - (target * target) / (2 * R), target);
  if (angle < 1 * rad) return 0;
  let tau = 0;
  for (let k = 0; k < 12; k++) {
    const d = ((k + 0.5) * target) / 12,
      h = c.terrain + d * Math.tan(angle) + (d * d) / (2 * R),
      p = columnAt(cols, d);
    if (h < p.terrain) return 0;
    tau +=
      ((((p.aod * 0.8) / 1.5) * Math.exp(-(h - p.terrain) / 1.5) +
        (0.049 / 8) * Math.exp(-Math.max(0, h) / 8) -
        Math.log(Math.max(0.025, 1 - p.cloud(h))) / 22) *
        target) /
      12;
  }
  return Math.exp(-tau);
}
function localTime(t) {
  return new Date(t * 1000 + 8 * 3600000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
}
export function timeRange(start, end, date) {
  const clock = (t) => {
    const local = localTime(t);
    const day = local.slice(0, 10);
    const prefix = day === date ? "" : day < date ? "前日 " : "次日 ";
    return prefix + local.slice(11);
  };
  return start === end ? clock(start) : clock(start) + "–" + clock(end);
}
export function evaluateProfile({ place, date, event, model, time, air }) {
  if (air.columns.length !== distances.length)
    throw new Error("大气截面采样点不完整");
  const cols = air.columns.map((c, i) => {
    if (
      ![c.low, c.mid, c.high, c.elevation, c.aod].every(Number.isFinite) ||
      c.aod < 0 ||
      !c.levels?.length
    )
      throw new Error("云层或 CAMS 气溶胶资料缺失");
    return { ...c, km: distances[i], layers: layers(c) };
  });
  const az = sunAt(time, place.lat, place.lon).az;
  // Compare clouds overhead and two sectors towards the solar horizon.
  const samples = [];
  for (let minutes = -24; minutes <= 24; minutes += 3) {
    const stamp = time + minutes * 60,
      alt = sunAt(stamp, place.lat, place.lon).alt;
    const sectors = cols.slice(0, 3).map((c) => {
      const seen = c.layers.map(
        (l) =>
          l.cover *
          toEye(cols, c.km, l) *
          illumination(cols, c.km, l.base + 0.04, alt),
      );
      return Math.max(0, ...seen);
    });
    samples.push({
      stamp,
      value: 0.64 * sectors[0] + 0.25 * sectors[1] + 0.11 * sectors[2],
    });
  }
  const peak = Math.max(...samples.map((s) => s.value));
  const mean = samples.reduce((a, s) => a + s.value, 0) / samples.length;
  // Dimensionless independent intensity scale: peak brightness plus persistence.
  // Thresholds are engineering choices, fixed before comparing observations.
  const score = Number((1.55 * peak + 1.8 * mean).toFixed(3));
  const active = samples.filter((s) => s.value >= Math.max(0.025, peak * 0.55));
  const windowTimes = active.length ? [active[0].stamp, active.at(-1).stamp] : null;
  const window = windowTimes
    ? timeRange(...windowTimes, date)
    : "未出现明显受光窗口";
  const verdict = grade(score),
    aod = cols[0].aod;
  const viewing =
    score < 0.075
      ? "预计霞光很弱"
      : score < 0.44
        ? "预计可见局部霞光"
        : "预计有较明显的火烧云";
  return {
    status: "ready",
    city: place.name,
    lat: place.lat,
    lon: place.lon,
    date,
    event,
    model,
    time: localTime(time),
    score,
    verdict,
    quality: score.toFixed(3) + "（" + verdict + "）",
    aod: aod.toFixed(3),
    az: Math.round(az),
    window,
    windowTimes,
    source: air.source,
    modelId: air.modelId,
    run: air.run || null,
    checked: air.fetchedAt,
    reason:
      viewing +
      "。" +
      (aod > 0.5 ? "气溶胶消光较强。" : "") +
      "低云覆盖 " +
      Math.round(cols[0].low * 100) +
      "%，中云 " +
      Math.round(cols[0].mid * 100) +
      "%，高云 " +
      Math.round(cols[0].high * 100) +
      "%。",
    columns: cols.map((c) => ({
      km: c.km,
      terrain: c.elevation,
      aod: c.aod,
      low: c.low,
      mid: c.mid,
      high: c.high,
      layers: c.layers.map((l) => ({
        base: l.base,
        top: l.top,
        cover: l.cover,
      })),
    })),
    samples: samples.map((s) => ({
      time: localTime(s.stamp).slice(11),
      value: +s.value.toFixed(3),
    })),
  };
}
export async function forecastAt({
  place,
  date,
  event,
  model,
  historical = false,
}) {
  const time = solarEvent(place, date, event);
  if (time === null)
    return {
      status: "missing",
      verdict: "当天没有该日出或日落事件",
      city: place.name,
      date,
      event,
      model,
    };
  const az = sunAt(time, place.lat, place.lon).az;
  const points = distances.map((k) => destination(place, az, k));
  const air = await fetchAtmosphere({
    points,
    date: new Date(time * 1000).toISOString().slice(0, 10),
    time,
    model,
    historical,
  });
  return evaluateProfile({ place, date, event, model, time, air });
}
