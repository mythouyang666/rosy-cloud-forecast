import test from "node:test";
import assert from "node:assert/strict";
import { readColumns } from "./weather.mjs";

const location = { lat: 28.5, lon: 98.9 };
const t = Date.UTC(2026, 11, 8, 9) / 1000;
function raw() {
  const metadata = {
    latitude: 28.5,
    longitude: 99,
    elevation: 3300,
    utc_offset_seconds: 0,
  };
  const hourly = {
    time: [t, t + 3600],
    cloud_cover_low: [0, 20],
    cloud_cover_mid: [20, 80],
    cloud_cover_high: [80, 100],
    precipitation: [0, 3],
  };
  for (const [level, height] of [
    [850, 1500],
    [700, 3000],
    [600, 4300],
    [400, 7200],
    [250, 10600],
  ]) {
    hourly["geopotential_height_" + level + "hPa"] = [height, height + 30];
    hourly["cloud_cover_" + level + "hPa"] = [0, 60];
    hourly["relative_humidity_" + level + "hPa"] = [50, 90];
  }
  return {
    weather: { ...metadata, hourly },
    air: {
      ...metadata,
      hourly: { time: [t, t + 3600], aerosol_optical_depth: [0.05, 0.15] },
    },
  };
}
test("廓线、分层云量和 AOD 使用同一有效时刻并过滤地下层", () => {
  const { weather, air } = raw();
  const [c] = readColumns(weather, air, [location], t + 1800);
  assert.equal(c.low, 0.1);
  assert.equal(c.mid, 0.5);
  assert.ok(Math.abs(c.aod - 0.1) < 1e-12);
  assert.equal(c.precipitation, 3);
  assert.deepEqual(
    c.levels.map((a) => a.pressure),
    [600, 400, 250],
  );
  assert.deepEqual(c.levels[0], {
    pressure: 600,
    z: 4315,
    rh: 0.7,
    cloud: 0.3,
  });
});
test("缺少的 AOD 和错位时间不当作晴空", () => {
  const { weather, air } = raw();
  air.hourly.aerosol_optical_depth[0] = null;
  assert.throws(
    () => readColumns(weather, air, [location], t + 1800),
    /气溶胶/,
  );
  assert.throws(() => readColumns(weather, air, [location], t - 1), /覆盖/);
});
test("零云量、零浑浊度与缺少资料分别处理", () => {
  const { weather, air } = raw();
  air.hourly.aerosol_optical_depth[0] = 0;
  const [c] = readColumns(weather, air, [location], t);
  assert.equal(c.aod, 0);
  assert.equal(c.low, 0);
  weather.hourly.cloud_cover_low[0] = null;
  assert.throws(() => readColumns(weather, air, [location], t), /缺少云层/);
});
