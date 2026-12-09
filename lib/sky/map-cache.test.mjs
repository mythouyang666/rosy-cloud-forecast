import test from "node:test";
import assert from "node:assert/strict";
import { cacheAge, cacheVersion, mapId, packGrid, unpackGrid, usableBundle, validGrid } from "./map-cache.mjs";
import { gridValue } from "./map-drawing.mjs";
import { regions } from "./regions.mjs";

const region = "中东";
const params = { region, model: "GFS", date: "2026-12-09", event: "set" };
const now = Date.parse("2026-12-09T03:00:00Z");
const run = "2026-12-08T12:00:00Z";
const grid = {
  ...params, bounds: regions[region], nx: 49, ny: 51, stepLon: 0.5, stepLat: 0.5,
  run, aerosolRun: run, updated: new Date(now).toISOString(),
  cells: Array.from({ length: 49 * 51 }, (_, i) => ({ score: i === 2 ? null : i / 1000 })),
};
const id = mapId(params);
const packed = packGrid(grid);
const bundle = {
  region, version: cacheVersion, checked: grid.updated, through: now / 1000 + 86400,
  grids: { [id]: packed },
};

test("跨网络序列化保留每个格点、零值、缺测和插值结果", () => {
  const result = unpackGrid(JSON.parse(JSON.stringify(bundle)), params, now);
  assert.ok(result.precomputed);
  assert.deepEqual(result.cells, grid.cells);
  for (const [lon, lat] of [[100, 17], [101, 17], [115.47, 31.61], [124, 42]])
    assert.equal(gridValue(result, lon, lat), gridValue(grid, lon, lat));
});

test("错误区域、时段、模式、无效或过期缓存均交回原计算路径", () => {
  for (const patch of [{region:"西南"}, {model:"EC"}, {date:"2026-12-10"}, {event:"rise"}])
    assert.equal(unpackGrid(bundle, { ...params, ...patch }, now), null);
  assert.equal(unpackGrid(bundle, params, now + cacheAge), null);
  assert.equal(unpackGrid(undefined, params, now), null);
  assert.equal(usableBundle({ ...bundle, version: -1 }, region, now), false);
  for (const invalid of [{scores:[]}, {scores:packed.scores.map(()=>null)}, {nx:4},
    {bounds:regions.东北}, {run:""}, {stepLon:0.25}, {event:"rise"}]) {
    assert.equal(validGrid({...packed,...invalid}, region, id), false);
  }
});
