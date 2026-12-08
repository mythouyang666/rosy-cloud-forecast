// Regional windows of Open-Meteo's public, CORS-enabled AWS spatial OM archive.
// The grid definitions match the model domains in the Open-Meteo source.
import {
  LruBlockCache,
  OmDataType,
  OmHttpBackend,
} from "@openmeteo/file-reader";

const s3 = "https://openmeteo.s3.amazonaws.com";
const quarter = {
  west: -180,
  south: -90,
  dx: 0.25,
  dy: 0.25,
  width: 1440,
  height: 721,
};
const grids = {
  ncep_gfs025: quarter,
  ncep_gfs013: {
    west: -180,
    south: (-0.11714935 * 1535) / 2,
    dx: 360 / 3072,
    dy: 0.11714935,
    width: 3072,
    height: 1536,
  },
  ecmwf_ifs025: quarter,
  cams_global: {
    west: -180,
    south: -90,
    dx: 0.4,
    dy: 0.4,
    width: 900,
    height: 451,
  },
};
const blockCache = new LruBlockCache(65536, 192);

function modelGrid(domain) {
  if (!Object.hasOwn(grids, domain)) throw new Error("不支持的空间资料模式");
  return grids[domain];
}

function iso(value) {
  return new Date(value).toISOString();
}

function cyclePath(stamp) {
  const time = iso(stamp);
  return (
    time.slice(0, 10).replaceAll("-", "/") +
    "/" +
    time.slice(11, 13) +
    time.slice(14, 16) +
    "Z"
  );
}

export async function latestSpatialRun(domain, run, signal) {
  modelGrid(domain);
  const suffix = run ? cyclePath(run) + "/meta.json" : "latest.json";
  const response = await fetch(s3 + "/data_spatial/" + domain + "/" + suffix, {
    signal,
  });
  if (!response.ok) throw new Error("模式起报清单缺失 HTTP " + response.status);
  const meta = await response.json();
  if (
    !meta.valid_times?.length ||
    !meta.variables?.length ||
    !Number.isFinite(Date.parse(meta.reference_time)) ||
    (run && Date.parse(meta.reference_time) !== Date.parse(run))
  )
    throw new Error("模式起报清单无效");
  return meta;
}

function windowFor(g, bounds) {
  const [w, s, e, n] = bounds;
  if (
    !(
      w < e &&
      s < n &&
      w >= g.west &&
      e <= g.west + (g.width - 1) * g.dx &&
      s >= g.south &&
      n <= g.south + (g.height - 1) * g.dy
    )
  )
    throw new Error("区域超出模式网格");
  const i = Math.floor((w - g.west) / g.dx),
    j = Math.floor((s - g.south) / g.dy);
  const iEnd = Math.ceil((e - g.west) / g.dx) + 1,
    jEnd = Math.ceil((n - g.south) / g.dy) + 1;
  return {
    west: g.west + i * g.dx,
    south: g.south + j * g.dy,
    dx: g.dx,
    dy: g.dy,
    nx: iEnd - i,
    ny: jEnd - j,
    ranges: [
      { start: j, end: jEnd },
      { start: i, end: iEnd },
    ],
  };
}

async function decode(reader, grid, ranges, signal) {
  const [ny, nx] = reader.getDimensions();
  if (ny !== grid.height || nx !== grid.width)
    throw new Error("空间气象场维度与模式不符");
  const data = await reader.read({
    type: OmDataType.FloatArray,
    ranges,
    signal,
    prefetchConcurrency: 4,
  });
  if (!data.some(Number.isFinite)) throw new Error("区域内没有有效格点");
  return data;
}

export async function loadSpatialSlice({
  domain,
  run,
  valid,
  bounds,
  variables,
  signal,
}) {
  const model = modelGrid(domain);
  const { ranges, ...window } = windowFor(model, bounds);
  const stamp = iso(valid);
  const name = stamp.slice(0, 13) + stamp.slice(14, 16) + ".om";
  const url =
    s3 + "/data_spatial/" + domain + "/" + cyclePath(run) + "/" + name;
  const backend = new OmHttpBackend({
    url,
    eTagValidation: false,
    timeoutMs: 15000,
    retries: 1,
  });
  const fields = {};
  signal?.throwIfAborted();
  await backend.withReader(blockCache, async (root) => {
    const unique = [...new Set(variables)];
    for (let i = 0; i < unique.length; i += 4) {
      signal?.throwIfAborted();
      const result = await Promise.allSettled(
        unique.slice(i, i + 4).map(async (key) => {
          const child = await root.getChildByName(key);
          if (!child) throw new Error("空间文件缺少 " + key);
          try {
            fields[key] = await decode(child, model, ranges, signal);
          } finally {
            child.dispose();
          }
        }),
      );
      const failed = result.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    }
  });
  return { ...window, fields };
}

// HSURF uses -999 for sea grid cells. Express those as sea-level elevation;
// missing/invalid values stay NaN so the ray solver can mark the cell missing.
export async function readTerrain(domain, bounds, signal) {
  const model = modelGrid(domain);
  const { ranges, ...window } = windowFor(model, bounds);
  const url = s3 + "/data/" + domain + "/static/HSURF.om";
  const backend = new OmHttpBackend({
    url,
    eTagValidation: false,
    timeoutMs: 15000,
    retries: 1,
  });
  const elevation = await backend.withReader(blockCache, async (root) =>
    decode(root, model, ranges, signal),
  );
  for (let i = 0; i < elevation.length; i++) {
    const z = elevation[i];
    elevation[i] = z === -999 ? 0 : z >= -500 && z < 9000 ? z : NaN;
  }
  return { ...window, fields: { elevation } };
}

export function nearestSpatialValue(slice, variable, lat, lon) {
  const i = Math.round((lon - slice.west) / slice.dx),
    j = Math.round((lat - slice.south) / slice.dy);
  if (i < 0 || j < 0 || i >= slice.nx || j >= slice.ny) return NaN;
  return slice.fields[variable]?.[j * slice.nx + i] ?? NaN;
}
