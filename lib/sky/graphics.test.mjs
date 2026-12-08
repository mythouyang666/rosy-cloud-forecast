import test from "node:test";
import assert from "node:assert/strict";
import { bands, scoreBand, gridValue, plotLayout } from "./map-drawing.mjs";
import { layerValue } from "./section-drawing.mjs";
import { mapSections } from "./map-grid.mjs";

test("参考色阶在 0.25 开始着色，弱信号保留原指数，缺测单列", () => {
  assert.equal(bands[1][0], 0.25);
  for (const x of [0, 0.018, 0.075, 0.15, 0.2499999])
    assert.equal(scoreBand(x), 0);
  for (let i = 1; i < bands.length; i++)
    assert.equal(scoreBand(bands[i][0]), i);
  assert.equal(scoreBand(3.2), bands.length - 1);
  for (const x of [null, NaN, -0.3]) assert.equal(scoreBand(x), -1);
});
test("地图的经纬度、双线性取值和缺测区一致", () => {
  const g = {
    bounds: [100, 17, 101, 18],
    nx: 2,
    ny: 2,
    stepLon: 1,
    stepLat: 1,
    cells: [0, 0.1, 0.2, 0.3].map((score) => ({ score })),
  };
  assert.equal(gridValue(g, 100, 17), 0);
  assert.equal(gridValue(g, 101, 18), 0.3);
  assert.ok(Math.abs(gridValue(g, 100.5, 17.5) - 0.15) < 1e-9);
  for (const w of [320, 820]) {
    const l = plotLayout(w, g.bounds);
    assert.equal(l.lon(l.x(100.25)), 100.25);
    assert.equal(l.lat(l.y(17.75)), 17.75);
  }
  g.cells[3].score = null;
  assert.equal(gridValue(g, 100.5, 17.5), null);
  assert.equal(gridValue(g, 100, 17), 0);
  assert.equal(gridValue(g, 101.01, 17.5), null);
});
test("中东部网格覆盖制图边界，每个格点沿本地太阳方向取十五个实点", () => {
  const m = mapSections("中东", "2026-12-08", "set", 0.5);
  assert.equal(m.sections.length, 2499);
  assert.equal(m.nx, 49);
  assert.equal(m.ny, 51);
  assert.equal(m.sections[0].place.lat, 17);
  assert.equal(m.sections.at(-1).place.lat, 42);
  assert.ok(m.sections.every((s) => s.points.length === 15));
  assert.notEqual(m.sections[0].time, m.sections.at(-1).time);
});
test("垂直截面按真实层高插值，保留地下与高空缺测", () => {
  const col = {
    elevation: 300,
    sectionLevels: [
      { z: 500, rh: 0.2, temp: 21 },
      { z: 1500, rh: 0.8, temp: 13 },
    ],
  };
  assert.deepEqual(layerValue(col, 1000), { rh: 50, temp: 17 });
  assert.deepEqual(layerValue(col, 500), { rh: 20, temp: 21 });
  assert.equal(layerValue(col, 1600), null);
  assert.equal(layerValue(col, 260), null);
});

test("EC 气压层按相对湿度与气压换算云量，不把整层云量赋给最湿一层", async () => {
  const { ecCloudFraction } = await import("./ec-cloud.mjs");
  assert.equal(ecCloudFraction(0.85, 1000), 0);
  assert.ok(Math.abs(ecCloudFraction(0.95, 1000) - 0.32740467) < 0.00001);
  assert.ok(Math.abs(ecCloudFraction(0.95, 500) - 0.5917517) < 0.00001);
  assert.equal(ecCloudFraction(1, 200), 1);
  assert.equal(ecCloudFraction(null, 200), null);
});

test("EC 格点读数先由整点湿度求云量，再混合到日落时刻", async () => {
  const { ecSpatialAt } = await import("./ec-spatial-hourly.mjs");
  const times = [0, 10800, 21600, 32400];
  const maps = [60, 60, 100, 100].map((rh) => ({
    west: 100,
    south: 18,
    dx: 0.25,
    dy: 0.25,
    nx: 1,
    ny: 1,
    fields: { relative_humidity_200hPa: [rh] },
  }));
  const product = { times, maps };
  const cloud = (t) => ecSpatialAt(product, 18, 100, t)("cloud_cover_200hPa");
  assert.equal(cloud(10800), 0);
  assert.equal(cloud(21600), 100);
  assert.equal(cloud(16200), (cloud(14400) + cloud(18000)) / 2);
  assert.ok(
    Number.isNaN(ecSpatialAt(product, 25, 100, 16200)("cloud_cover_200hPa")),
  );
});

test("说明表每一个鲜艳度区间与内核输出严格对应", async () => {
  const { intensityGrades, grade } = await import("./engine.mjs");
  const expected = [
    [0, "基本不烧"],
    [0.018, "微烧"],
    [0.075, "小烧"],
    [0.15, "小到中烧"],
    [0.44, "中到大烧"],
    [0.72, "大烧"],
  ];
  assert.deepEqual(
    intensityGrades.map(({ min, label }) => [min, label]),
    expected,
  );
  for (const [i, [min, label]] of expected.entries()) {
    assert.equal(grade(min), label);
    if (i) assert.equal(grade(min - 0.001), expected[i - 1][1]);
  }
  assert.equal(grade(0.25), "小到中烧");
});
