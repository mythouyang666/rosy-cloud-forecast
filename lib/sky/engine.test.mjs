import test from "node:test";
import assert from "node:assert/strict";
import {
  destination,
  distances,
  evaluateProfile,
  grade,
  solarEvent,
  sunAt,
} from "./engine.mjs";
import { eventDate } from "./forecast.mjs";
const place = { name: "香港", lat: 22.27832, lon: 114.17469 },
  date = "2026-12-08";
test("香港日出日落与香港天文台年历在两分钟内，朝霞跨 UTC 日期", () => {
  // Hong Kong Observatory, Hong Kong Almanac 2026, December 8.
  for (const [event, clock] of [
    ["rise", "06:50"],
    ["set", "17:40"],
  ]) {
    const time = solarEvent(place, date, event);
    assert.ok(
      Math.abs(time - Date.parse(date + "T" + clock + ":00+08:00") / 1000) <
        120,
    );
    assert.ok(Math.abs(sunAt(time, place.lat, place.lon).alt + 0.833) < 0.005);
  }
  assert.equal(
    new Date(solarEvent(place, date, "rise") * 1000).toISOString().slice(0, 10),
    "2026-12-07",
  );
  assert.equal(
    eventDate("rise_2", new Date("2026-12-31T16:01:00Z")),
    "2027-01-02",
  );
  assert.equal(solarEvent({ lat: 89, lon: 0 }, date, "rise"), null);
});
test("太阳方向沿大圆取样，跨经度边界仍合法", () => {
  const here = { lat: 0, lon: 179.9 };
  const point = destination(here, 90, 100);
  assert.ok(point.lon < 0 && point.lon >= -180);
  assert.ok(Math.abs(point.lat) < 1e-9);
});
function synthetic({ cover = 1, aod = 0.15, upstream = false, cloudBandKm } = {}) {
  const time = solarEvent(place, date, "set");
  const columns = distances.map((km, i) => ({
    elevation: 50,
    low: 0,
    mid: 0,
    high: i === 0 ? cover : 0,
    aod,
    levels: [
      { z: 1500, rh: 0.5, cloud: 0 },
      { z: 4500, rh: 0.5, cloud: 0 },
      { z: 7500, rh: 0.9, cloud: i === 0 ? cover : 0 },
      { z: 10000, rh: 0.5, cloud: 0 },
    ],
  }));
  for (const [i, c] of columns.entries()) {
    if ((upstream && i > 0) || distances[i] === cloudBandKm) {
      c.low = c.mid = c.high = 1;
      for (const l of c.levels) l.cloud = 1;
    }
  }
  return evaluateProfile({
    place,
    date,
    event: "set",
    model: "GFS",
    time,
    air: { columns },
  });
}
test("620 公里光路保留原采样位置，新采样点上的独立云带影响评分", () => {
  const clearPath = synthetic();
  const points = clearPath.columns.map((column) => column.km);
  assert.equal(points.length, 15);
  assert.equal(points[0], 0);
  assert.equal(points.at(-1), 620);
  assert.ok([0, 35, 85, 160, 270, 420, 620].every((km) => points.includes(km)));
  assert.ok(points.slice(1).every((km, i) => km > points[i] && km - points[i] <= 50));
  assert.ok(synthetic({ cloudBandKm: 470 }).score < clearPath.score);
});
test("晴空强度为零，上游遮光和强气溶胶削弱同一层云的霞光", () => {
  const clearSky = synthetic({ cover: 0 }),
    lit = synthetic();
  assert.equal(clearSky.score, 0);
  assert.equal(clearSky.verdict, "基本不烧");
  assert.ok(lit.score > 0);
  assert.ok(synthetic({ upstream: true }).score < lit.score);
  assert.ok(synthetic({ aod: 1.5 }).score < lit.score);
  assert.throws(() => synthetic({ aod: null }), /缺失/);
});
test("独立固定六档在边界处单调", () => {
  assert.deepEqual([0, 0.018, 0.075, 0.15, 0.44, 0.72].map(grade), [
    "基本不烧",
    "微烧",
    "小烧",
    "小到中烧",
    "中到大烧",
    "大烧",
  ]);
});

test("头顶不透明低云遮住与它相接的上层云", () => {
  const time = solarEvent(place, date, "set");
  function scoreWithUpperCloud(upper) {
    const columns = distances.map((_, i) => ({
      elevation: 0,
      low: i === 0 ? 1 : 0,
      mid: i === 0 ? upper : 0,
      high: 0,
      aod: 0.12,
      levels: [
        { z: 600, rh: 0.9, cloud: i === 0 ? 1 : 0 },
        { z: 4500, rh: 0.9, cloud: i === 0 ? upper : 0 },
        { z: 10000, rh: 0.3, cloud: 0 },
      ],
    }));
    return evaluateProfile({
      place,
      date,
      event: "set",
      model: "GFS",
      time,
      air: { columns },
    }).score;
  }
  assert.equal(scoreWithUpperCloud(0.8), scoreWithUpperCloud(0));
});
