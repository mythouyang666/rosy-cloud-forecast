import { ecSpatialAt } from "./ec-spatial-hourly.mjs";
import { regions } from "./regions.mjs";
import { mapSections, scoreRegion } from "./map-grid.mjs";
import { PRESSURES } from "./weather.mjs";
import {
  latestSpatialRun,
  loadSpatialSlice,
  readTerrain,
  nearestSpatialValue,
} from "./spatial.mjs";

const HOUR = 3600;
const bands = ["cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"];
const aerosol = "aerosol_optical_depth";
const pressureKeys = PRESSURES.map((pressure) => ({
  pressure,
  z: "geopotential_height_" + pressure + "hPa",
  rh: "relative_humidity_" + pressure + "hPa",
  cloud: "cloud_cover_" + pressure + "hPa",
}));
const sectionPressures = [
  1000, 975, 950, 925, 900, 875, 850, 800, 750, 700, 650, 600, 550, 500, 450,
  400, 350, 300, 250, 200, 150, 100, 70, 50,
];
const fieldsFor = {
  ncep_gfs025: pressureKeys.flatMap((p) => [p.z, p.rh, p.cloud]),
  ncep_gfs013: bands,
  ecmwf_ifs025: [...bands, ...pressureKeys.flatMap((p) => [p.z, p.rh])],
  cams_global: [aerosol],
};
const seconds = (iso) => Date.parse(iso) / 1000;
const stamp = (t) => new Date(t * 1000).toISOString();

async function chooseModelRuns(
  domains,
  firstTime,
  lastTime,
  signal,
  preferredRun,
  section = false,
) {
  const period = (domains[0] === "cams_global" ? 12 : 6) * HOUR;
  const latest = () =>
    Promise.all(domains.map((d) => latestSpatialRun(d, undefined, signal)));
  let current;
  let failure;
  let candidates = [];
  const requested = preferredRun ? seconds(preferredRun) : NaN;
  if (Number.isFinite(requested) && requested <= firstTime)
    candidates.push(requested);
  for (let attempt = 0; attempt < 4; attempt++) {
    signal?.throwIfAborted();
    if (!candidates.length) {
      if (current) break;
      current = await latest();
      const newest = Math.min(
        ...current.map((m) => seconds(m.reference_time)),
        Math.floor(firstTime / period) * period,
      );
      candidates = [newest, newest - period, newest - 2 * period].filter(
        (t) => t !== requested,
      );
    }
    const candidate = candidates.shift();
    if (candidate === undefined) break;
    try {
      const metas = await Promise.all(
        domains.map((d, i) =>
          current && seconds(current[i].reference_time) === candidate
            ? current[i]
            : latestSpatialRun(d, stamp(candidate), signal),
        ),
      );
      return metas.map((m, i) => {
        const domain = domains[i];
        const fields = [...fieldsFor[domain]];
        if (
          section &&
          (domain === "ncep_gfs025" || domain === "ecmwf_ifs025")
        ) {
          for (const p of sectionPressures) {
            for (const name of [
              "temperature",
              "geopotential_height",
              "relative_humidity",
            ]) {
              const key = name + "_" + p + "hPa";
              if (m.variables.includes(key) && !fields.includes(key))
                fields.push(key);
            }
          }
        }
        if (fields.some((key) => !m.variables.includes(key)))
          throw new Error(domain + " 缺少垂直云场或气溶胶");
        const times = m.valid_times
          .map(seconds)
          .filter(Number.isFinite)
          .sort((a, b) => a - b);
        const lo = times.findLastIndex((t) => t <= firstTime);
        const hi = times.findIndex((t) => t >= lastTime);
        if (lo < 0 || hi < lo)
          throw new Error(domain + " 起报没有覆盖太阳事件");
        const expected = domain === "ecmwf_ifs025" ? 3 * HOUR : HOUR;
        const selected =
          domain === "ecmwf_ifs025"
            ? times.slice(Math.max(0, lo - 1), hi + 2)
            : times.slice(lo, hi + 1);
        if (selected.some((t, j) => j > 0 && t - selected[j - 1] > expected))
          throw new Error(domain + " 空间场时次有缺口");
        return {
          domain,
          run: m.reference_time,
          times: selected,
          fields,
          maps: [],
        };
      });
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

function sampleAt(product, lat, lon, time) {
  let right = product.times.findIndex((t) => t >= time);
  if (right < 0 || time < product.times[0]) return () => NaN;
  const left = product.times[right] === time ? right : right - 1;
  const a = product.maps[left],
    b = product.maps[right];
  // Both slices share an identical geographic window on the native model grid.
  const i = Math.round((lon - a.west) / a.dx),
    j = Math.round((lat - a.south) / a.dy);
  if (i < 0 || j < 0 || i >= a.nx || j >= a.ny) return () => NaN;
  const k = j * a.nx + i;
  if (right === left) return (key) => a.fields[key]?.[k] ?? NaN;
  const weight =
    (time - product.times[left]) / (product.times[right] - product.times[left]);
  return (key) => {
    const x = a.fields[key]?.[k],
      y = b.fields[key]?.[k];
    return x + (y - x) * weight;
  };
}
function fraction(x) {
  return Number.isFinite(x) && x >= 0 && x <= 100 ? x / 100 : null;
}

/**
 * Build a shared atmospheric sampler over every point of a sightline or map.
 * All input times are Unix seconds UTC. Points must enclose the sampled ray.
 * Returns the exact weather and CAMS cycles used. Calls to read may return null
 * where the native grid has no valid profile, and never extrapolate in time.
 */
export async function loadProfileField({
  points,
  first,
  last,
  model,
  options = {},
  preferredRun,
  section = false,
}) {
  if (
    !["GFS", "EC"].includes(model) ||
    !points?.length ||
    !Number.isFinite(first) ||
    !Number.isFinite(last) ||
    first > last
  )
    throw new Error("区域、模式或时段无效");
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const edge = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { lon, lat } of points) {
    edge[0] = Math.min(edge[0], lon);
    edge[1] = Math.min(edge[1], lat);
    edge[2] = Math.max(edge[2], lon);
    edge[3] = Math.max(edge[3], lat);
  }
  if (edge[0] === edge[2]) {
    edge[0] -= 0.001;
    edge[2] += 0.001;
  }
  if (edge[1] === edge[3]) {
    edge[1] -= 0.001;
    edge[3] += 0.001;
  }
  const domains =
    model === "GFS" ? ["ncep_gfs025", "ncep_gfs013"] : ["ecmwf_ifs025"];
  onProgress?.("读取空间模式起报清单", 0, 1);
  const [weather, cams] = await Promise.all([
    chooseModelRuns(domains, first, last, signal, preferredRun, section),
    chooseModelRuns(["cams_global"], first, last, signal),
  ]);
  // GFS surface bands are supplied on its 0.117° grid, pressure levels on
  // 0.25°. CAMS 0.4° has its own cycle and interpolates independently.
  const products = [...weather, ...cams];
  const jobs = [];
  let terrain;
  jobs.push(async () => {
    terrain = await readTerrain(domains[0], edge, signal);
  });
  for (const p of products)
    p.times.forEach((t, i) => {
      jobs.push(async () => {
        p.maps[i] = await loadSpatialSlice({
          domain: p.domain,
          run: p.run,
          valid: stamp(t),
          bounds: edge,
          variables: p.fields,
          signal,
        });
      });
    });
  let next = 0,
    completed = 0,
    failure;
  onProgress?.("读取模式原生空间网格", 0, jobs.length);
  const run = async () => {
    while (!failure && next < jobs.length) {
      const job = jobs[next++];
      try {
        signal?.throwIfAborted();
        await job();
        onProgress?.("读取模式原生空间网格", ++completed, jobs.length);
      } catch (err) {
        failure = err;
      }
    }
  };
  await Promise.all([run(), run()]);
  if (failure) throw failure;
  function read({ lat, lon }, time) {
    const pressure =
      model === "EC"
        ? ecSpatialAt(weather[0], lat, lon, time)
        : sampleAt(weather[0], lat, lon, time);
    const cover = weather[1] ? sampleAt(weather[1], lat, lon, time) : pressure;
    const elevation = nearestSpatialValue(terrain, "elevation", lat, lon);
    const aod = sampleAt(cams[0], lat, lon, time)(aerosol);
    const [low, mid, high] = bands.map((key) => fraction(cover(key)));
    if (
      !Number.isFinite(elevation) ||
      !Number.isFinite(aod) ||
      aod < 0 ||
      aod > 50 ||
      [low, mid, high].includes(null)
    )
      return null;
    const levels = [];
    for (const key of pressureKeys) {
      const z = pressure(key.z),
        rh = fraction(pressure(key.rh)),
        cloud = fraction(pressure(key.cloud));
      if (
        Number.isFinite(z) &&
        z > elevation &&
        z <= 20000 &&
        (rh !== null || cloud !== null)
      )
        levels.push({ pressure: key.pressure, z, rh, cloud });
    }
    if (levels.length < 3 || levels.at(-1).z - levels[0].z < 3500) return null;
    const result = { low, mid, high, aod, elevation, levels };
    if (section) {
      result.sectionLevels = [];
      for (const p of sectionPressures) {
        const z = pressure("geopotential_height_" + p + "hPa");
        const rh = fraction(pressure("relative_humidity_" + p + "hPa"));
        const temp = pressure("temperature_" + p + "hPa");
        if (
          z > elevation &&
          Number.isFinite(z) &&
          Number.isFinite(temp) &&
          temp >= -120 &&
          temp <= 65 &&
          rh !== null
        )
          result.sectionLevels.push({ z, rh, temp, pressure: p });
      }
    }
    return result;
  }
  return {
    read,
    source: "spatial-om",
    profileStep: 0.25,
    run: weather[0].run,
    aerosolRun: cams[0].run,
    updated: new Date().toISOString(),
  };
}

export async function forecastSpatialRegion(
  region,
  date,
  event,
  model,
  options = {},
) {
  if (!Object.hasOwn(regions, region)) throw new Error("未知区域");
  const [west, south, east, north] = regions[region];
  const spacing = Math.max(east - west, north - south) > 18 ? 0.5 : 0.25;
  const mesh = mapSections(region, date, event, spacing);
  const points = [];
  let first = Infinity,
    last = -Infinity;
  for (const section of mesh.sections) {
    if (section.time === null) continue;
    first = Math.min(first, section.time);
    last = Math.max(last, section.time);
    points.push(...section.points);
  }
  if (!points.length) throw new Error("区域内没有这个太阳事件。");
  const { read, ...provenance } = await loadProfileField({
    points,
    first,
    last,
    model,
    options,
  });
  const result = await scoreRegion(mesh, date, event, model, read, options);
  return { ...result, ...provenance };
}
