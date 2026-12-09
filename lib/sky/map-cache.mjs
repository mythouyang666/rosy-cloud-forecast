import { regions } from "./regions.mjs";

export const cacheVersion = 1;
export const regionFiles = {
  中东: "central", 东北: "northeast", 西南: "southwest",
  南海: "south", 西北: "northwest", 日本: "japan",
};
export const mapId = ({ date, event, model }) => [date, event, model].join("/");
export const cacheFile = (region) => "map-data/" + regionFiles[region] + ".json";
export const cacheAge = 9 * 3600000;

// Keep the exact three-decimal forecasts and missing values. Coordinates and
// verdicts are redundant for rendering and hit testing on a regular grid.
export function packGrid({ cells, ...metadata }) {
  return { ...metadata, scores: cells.map((c) => c.score) };
}

export function validGrid(grid, region, id) {
  const bounds = regions[region];
  if (!bounds || !grid || mapId(grid) !== id || !Array.isArray(grid.scores) ||
      !["rise", "set"].includes(grid.event) || !["EC", "GFS"].includes(grid.model) ||
      !Number.isFinite(Date.parse(grid.run)) || !Number.isFinite(Date.parse(grid.aerosolRun)) ||
      !Number.isFinite(Date.parse(grid.updated)) ||
      !bounds.every((v, i) => grid.bounds?.[i] === v)) return false;
  const step = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) > 18 ? 0.5 : 0.25;
  return grid.stepLat === step && grid.stepLon === step &&
    grid.nx === 1 + (bounds[2] - bounds[0]) / step &&
    grid.ny === 1 + (bounds[3] - bounds[1]) / step &&
    grid.scores.length === grid.nx * grid.ny &&
    grid.scores.every((s) => s === null || (Number.isFinite(s) && s >= 0)) &&
    grid.scores.some(Number.isFinite);
}

export function usableBundle(bundle, region, now = Date.now()) {
  const age = now - Date.parse(bundle?.checked);
  return bundle?.version === cacheVersion && bundle.region === region &&
    age >= -300000 && age < cacheAge && Number.isFinite(bundle.through) &&
    bundle.through > now / 1000 && !!bundle.grids;
}

export function unpackGrid(bundle, params, now = Date.now()) {
  if (!usableBundle(bundle, params.region, now)) return null;
  const id = mapId(params);
  const grid = bundle.grids[id];
  if (!validGrid(grid, params.region, id)) return null;
  const { scores, ...meta } = grid;
  return { ...meta, precomputed: true, cells: scores.map((score) => ({ score })) };
}

const bundles = new Map();
export async function loadBundle(region, now = Date.now()) {
  const entry = bundles.get(region);
  if (entry && now - entry.time < 300000 && usableBundle(entry.value, region, now))
    return entry.value;
  const url = new URL(cacheFile(region), document.baseURI);
  url.searchParams.set("v", String(Math.floor(now / 300000)));
  const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error("地图预计算文件暂缺");
  const value = await response.json();
  if (!usableBundle(value, region, now)) throw new Error("预计算地图已过期");
  bundles.set(region, { time: now, value });
  return value;
}
