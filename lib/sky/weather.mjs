// Open-Meteo global GFS, ECMWF IFS open data and CAMS Global AOD (550 nm).
// Valid times here are Unix seconds UTC. Heights are metres above mean sea level.
// References: open-meteo.com/en/docs/{gfs-api,ecmwf-api,air-quality-api,single-runs-api}
export const MODEL_IDS = { GFS: "gfs_global", EC: "ecmwf_ifs025" };
export const PRESSURES = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200];
export const WEATHER_FIELDS = [
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  "precipitation",
  ...PRESSURES.flatMap((p) =>
    ["geopotential_height", "relative_humidity", "cloud_cover"].map(
      (v) => v + "_" + p + "hPa",
    ),
  ),
];

const HOUR = 3600;
const CYCLE = 6 * HOUR;
const weatherApi = "https://api.open-meteo.com/v1/forecast";
const historyApi = "https://historical-forecast-api.open-meteo.com/v1/forecast";
const runsApi = "https://single-runs-api.open-meteo.com/v1/forecast";
const camsApi = "https://air-quality-api.open-meteo.com/v1/air-quality";
const cache = new Map();
const asIso = (t) => new Date(t * 1000).toISOString();
const asHour = (t) => asIso(t).slice(0, 16);
const arrayOf = (x) => (Array.isArray(x) ? x : [x]);
const inRange = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;

function validationError(text) {
  return new Error(text);
}

async function getJson(endpoint, params) {
  const url = endpoint + "?" + new URLSearchParams(params);
  const cached = cache.get(url);
  if (cached && cached.expires > Date.now()) return cached.response;
  const response = (async () => {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok)
      throw new Error(
        "数据服务 " + new URL(endpoint).hostname + " 返回 HTTP " + res.status,
      );
    const result = await res.json();
    if (result?.error) throw new Error("气象数据服务未能返回所选模式");
    return result;
  })();
  // Share identical in-flight queries. Keep per-isolate usage small even with many sites.
  if (cache.size >= 12) cache.delete(cache.keys().next().value);
  cache.set(url, { response, expires: Date.now() + 300000 });
  try {
    return await response;
  } catch (e) {
    if (cache.get(url)?.response === response) cache.delete(url);
    throw e;
  }
}

function validatePoints(points) {
  if (
    !Array.isArray(points) ||
    !points.length ||
    points.length > 64 ||
    !points.every((p) => inRange(p?.lat, -90, 90) && inRange(p?.lon, -180, 180))
  )
    throw validationError("经纬度无效或截面取样点过多。");
}
function coords(points) {
  return {
    latitude: points.map((p) => p.lat.toFixed(4)).join(","),
    longitude: points.map((p) => p.lon.toFixed(4)).join(","),
    timezone: "GMT",
    timeformat: "unixtime",
    cell_selection: "nearest",
  };
}
function hours(time) {
  return {
    start_hour: asHour(Math.floor(time / HOUR) * HOUR),
    end_hour: asHour(Math.ceil(time / HOUR) * HOUR),
  };
}
function bracket(record, time, point, maxDeg) {
  // The API preserves input order. Verify coordinates as well so reordered/missing
  // grid columns cannot be attributed to the wrong place along the solar azimuth.
  if (
    !record ||
    !Number.isFinite(record.latitude) ||
    !Number.isFinite(record.longitude) ||
    Math.abs(record.latitude - point.lat) > maxDeg ||
    Math.abs(((record.longitude - point.lon + 540) % 360) - 180) *
      Math.cos((point.lat * Math.PI) / 180) >
      maxDeg
  )
    throw validationError("模式返回的网格与所选截面不一致。");
  const hourly = record.hourly;
  const lo = Math.floor(time / HOUR) * HOUR,
    hi = Math.ceil(time / HOUR) * HOUR;
  const left = hourly?.time?.indexOf(lo),
    right = hourly?.time?.indexOf(hi);
  if (
    !Number.isInteger(left) ||
    left < 0 ||
    !Number.isInteger(right) ||
    right < 0 ||
    record.utc_offset_seconds !== 0
  )
    throw validationError("资料没有覆盖所选日出日落时刻。");
  return {
    read(key, min, max) {
      const a = hourly[key]?.[left],
        b = hourly[key]?.[right];
      if (!inRange(a, min, max) || !inRange(b, min, max)) return null;
      return left === right ? a : a + ((b - a) * (time - lo)) / (hi - lo);
    },
    // Precipitation is accumulated over the preceding hour, not instantaneous.
    accumulation(key) {
      const x = hourly[key]?.[right];
      return inRange(x, 0, 1000) ? x : null;
    },
  };
}

function weatherColumns(weather, points, time) {
  const rows = arrayOf(weather);
  if (rows.length !== points.length)
    throw validationError("分层气象资料缺少部分截面。");
  return rows.map((row, i) => {
    const p = points[i],
      data = bracket(row, time, p, 1.0);
    const elevation = row.elevation;
    if (!inRange(elevation, -600, 9500))
      throw validationError("取样点缺少地形高程。");
    const fraction = (key) => {
      const pct = data.read(key, 0, 100);
      return pct === null ? null : pct / 100;
    };
    const low = fraction("cloud_cover_low"),
      mid = fraction("cloud_cover_mid"),
      high = fraction("cloud_cover_high");
    const levels = [];
    for (const pressure of PRESSURES) {
      const suffix = "_" + pressure + "hPa";
      const z = data.read("geopotential_height" + suffix, -1000, 20000);
      const cloud = fraction("cloud_cover" + suffix),
        rh = fraction("relative_humidity" + suffix);
      if (z !== null && z > elevation && (cloud !== null || rh !== null))
        levels.push({ pressure, z, rh, cloud });
    }
    if (
      [low, mid, high].includes(null) ||
      levels.length < 3 ||
      levels.at(-1).z - levels[0].z < 3500
    )
      throw validationError("所选模式缺少云层或高空廓线，无法计算霞光。");
    return {
      lat: p.lat,
      lon: p.lon,
      elevation,
      low,
      mid,
      high,
      precipitation: data.accumulation("precipitation"),
      levels,
    };
  });
}
function aodColumns(raw, points, time) {
  const rows = arrayOf(raw);
  if (rows.length !== points.length)
    throw validationError("CAMS 缺少部分截面。");
  return rows.map((r, i) => {
    const aod = bracket(r, time, points[i], 1.2).read(
      "aerosol_optical_depth",
      0,
      50,
    );
    if (aod === null)
      throw validationError(
        "CAMS 在所选时刻缺少有效的 550 nm 气溶胶光学厚度。",
      );
    return aod;
  });
}
// Accept raw bulk archive responses, allowing offline validation to use the
// same vertical/geographic filters and temporal interpolation as the website.
export function readColumns(weather, aerosol, points, time) {
  validatePoints(points);
  const aod = aodColumns(aerosol, points, time);
  return weatherColumns(weather, points, time).map((col, i) => ({
    ...col,
    aod: aod[i],
  }));
}
async function weatherProduct(points, time, model, historical) {
  const settings = {
    ...coords(points),
    models: MODEL_IDS[model],
    hourly: WEATHER_FIELDS.join(","),
  };
  if (!historical) {
    // Global models take about 4–6 hours to disseminate. Verify each requested
    // cycle from the single-run archive before attaching its timestamp.
    const availableAt = Math.min(Date.now() / 1000, time);
    const newest = Math.floor((availableAt - 6 * HOUR) / CYCLE) * CYCLE;
    for (const run of [newest, newest - CYCLE]) {
      const days = Math.ceil(
        (Math.ceil(time / HOUR) * HOUR - run + HOUR) / 86400,
      );
      try {
        const raw = await getJson(runsApi, {
          ...settings,
          run: asHour(run),
          forecast_days: String(Math.max(1, days)),
        });
        if (!arrayOf(raw).every((r) => r?.hourly?.time?.[0] === run)) continue;
        return {
          columns: weatherColumns(raw, points, time),
          run: asIso(run),
          source: "single-run",
        };
      } catch (error) {
        if (String(error).includes("HTTP 429")) throw error;
      }
    }
  }
  const raw = await getJson(historical ? historyApi : weatherApi, {
    ...settings,
    ...hours(time),
  });
  return {
    columns: weatherColumns(raw, points, time),
    run: null,
    source: historical ? "historical-forecast" : "rolling-forecast",
  };
}

/**
 * Fetch one vertical section at an astronomical event. Each input point gets
 * fractional low/mid/high cloud, precipitation (mm during the containing hour),
 * interpolated pressure levels (z ASL, RH and cloud fractions), and CAMS AOD.
 * 'run' applies only to weather fields. The separate CAMS API serves a rolling
 * product without an individually identified initialization time.
 */
export async function fetchAtmosphere({
  points,
  date,
  time,
  model,
  historical = false,
}) {
  validatePoints(points);
  if (
    !Object.hasOwn(MODEL_IDS, model) ||
    !Number.isSafeInteger(time) ||
    time < 0 ||
    time > 4102444800 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    asIso(time).slice(0, 10) !== date
  )
    throw validationError("模式、UTC 日期或太阳事件时刻无效。");
  const [weather, aerosol] = await Promise.all([
    weatherProduct(points, time, model, historical),
    getJson(camsApi, {
      ...coords(points),
      ...hours(time),
      domains: "cams_global",
      hourly: "aerosol_optical_depth",
    }),
  ]);
  const aod = aodColumns(aerosol, points, time);
  return {
    model,
    modelId: MODEL_IDS[model],
    source: weather.source,
    run: weather.run,
    validTime: time,
    aerosolModel: "CAMS Global",
    aerosolRun: null,
    fetchedAt: new Date().toISOString(),
    columns: weather.columns.map((col, i) => ({ ...col, aod: aod[i] })),
  };
}

// Each point on a regional map has its own solar event time. Fetch the enclosing
// UTC hours once, then use the same column interpolation as the single-city view.
export async function fetchRegionalAtmospheres(sections, model) {
  if (!Object.hasOwn(MODEL_IDS, model) || !sections.length)
    throw validationError("无效区域模式。");
  const points = sections.flatMap((section) => section.points);
  validatePoints(points);
  const times = sections.map((s) => s.time);
  const period = {
    start_hour: hours(Math.min(...times)).start_hour,
    end_hour: hours(Math.max(...times)).end_hour,
  };
  const common = { ...coords(points), ...period };
  const [rawWeather, rawAerosol] = await Promise.all([
    getJson(weatherApi, {
      ...common,
      models: MODEL_IDS[model],
      hourly: WEATHER_FIELDS.join(","),
    }),
    getJson(camsApi, {
      ...common,
      domains: "cams_global",
      hourly: "aerosol_optical_depth",
    }),
  ]);
  const weather = arrayOf(rawWeather),
    aerosol = arrayOf(rawAerosol);
  if (weather.length !== points.length || aerosol.length !== points.length)
    throw validationError("区域格点资料不完整。");
  let offset = 0;
  return sections.map(({ points, time }) => {
    const start = offset;
    offset += points.length;
    try {
      const columns = readColumns(
        weather.slice(start, offset),
        aerosol.slice(start, offset),
        points,
        time,
      );
      return {
        model,
        modelId: MODEL_IDS[model],
        source: "rolling-forecast",
        run: null,
        fetchedAt: new Date().toISOString(),
        columns,
      };
    } catch {
      return null;
    }
  });
}

// The air-quality API accepts seven calendar days, but pads the tail with
// nulls. Check the rolling products together, then validate the full seven
// profiles as usual when the user requests an individual forecast.
const coverageFields = [
  "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
  "geopotential_height_500hPa", "relative_humidity_500hPa",
];
export function commonHours(weather, aerosol) {
  const air = aerosol.hourly, sky = weather.hourly;
  const aod = new Set(air.time.filter((t, i) =>
    Number.isFinite(t) && inRange(air.aerosol_optical_depth[i], 0, 50)));
  const keys = Object.values(MODEL_IDS).flatMap((m) =>
    coverageFields.map((key) => key + "_" + m));
  const hours = new Set(sky.time.filter((t, i) =>
    aod.has(t) && keys.every((key) => Number.isFinite(sky[key]?.[i]))));
  return { through: hours.size ? Math.max(...hours) : 0, hours };
}

export async function pointCoverage(place) {
  // Include yesterday UTC so today's sunrise in China is still selectable.
  const common = { ...coords([place]), past_days: 1, forecast_days: 7 };
  const [weather, aerosol] = await Promise.all([
    getJson(weatherApi, {
      ...common, models: Object.values(MODEL_IDS).join(","),
      hourly: coverageFields.join(","),
    }),
    getJson(camsApi, {
      ...common, domains: "cams_global", hourly: "aerosol_optical_depth",
    }),
  ]);
  return { places: [place], ...commonHours(weather, aerosol) };
}
