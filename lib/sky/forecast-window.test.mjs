import test from "node:test";
import assert from "node:assert/strict";
import { eventDate, eventLabel, eventOptions, isEvent } from "./forecast.mjs";
import { solarEvent } from "./engine.mjs";
import { mapSections } from "./map-grid.mjs";
import { commonHours } from "./weather.mjs";
import { hasTimeGap, mapCoverage } from "./model-runs.mjs";

const now = new Date("2026-12-09T02:45:00Z");
const sh = { lat: 31.23, lon: 121.47 };
const hk = { lat: 22.28, lon: 114.17 };
const bjt = (date) => Date.parse(date + ":00+08:00") / 1000;

test("相对日期按北京时间跨年，兼容旧链接，拒绝错误时段", () => {
  const before = new Date("2026-12-31T15:59:59Z");
  const after = new Date("2026-12-31T16:00:00Z");
  assert.equal(eventDate("set_5", before), "2027-01-04");
  assert.equal(eventDate("rise_5", after), "2027-01-05");
  assert.equal(eventLabel("set_1", after), "今天日落");
  assert.equal(eventLabel("rise_2", after), "明天日出");
  assert.equal(eventLabel("rise_6", before), "01/05 日出");
  for (const bad of ["set_0", "rise_-1", "rise_2a", "rise_02", null])
    assert.equal(isEvent(bad), false);
});

test("按各地日出、日落分别截止，允许第六天只有日出", () => {
  const dates = (place, through) => eventOptions({ places: [place], through }, now);
  const end = bjt("2026-12-13T20:00");
  for (const place of [sh, hk, {lat:32.06,lon:118.80}, {lat:31.30,lon:120.59}, {lat:22.54,lon:114.06}]) {
    assert.equal(Object.keys(dates(place, end)).length, 10);
    assert.equal(dates(place, end).set_5, "12/13 日落");
    const next = dates(place, bjt("2026-12-14T08:00"));
    assert.equal(next.rise_6, "12/14 日出");
    assert.equal(next.set_6, undefined);
  }
  const late = { lat: 43.8, lon: 87.6 };
  assert.equal(dates(late, bjt("2026-12-14T08:00")).rise_6, undefined);
  const sunrise = solarEvent(sh, "2026-12-13", "rise");
  assert.ok(dates(sh, sunrise).rise_5);
  assert.equal(dates(sh, sunrise - 1).rise_5, undefined);
});

test("三种资料按时间戳取交集，AOD 为零有效，空尾和中间缺测不插补", () => {
  const start = bjt("2026-12-09T00:00");
  const time = Array.from({ length: 7 * 24 }, (_, i) => start + i * 3600);
  const sky = { time };
  for (const model of ["gfs_global", "ecmwf_ifs025"])
    for (const field of ["cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
      "geopotential_height_500hPa", "relative_humidity_500hPa"])
      sky[field + "_" + model] = time.map(() => 1);
  const air = { time: time.slice(1), aerosol_optical_depth: time.slice(1).map(
    (t) => t <= bjt("2026-12-13T20:00") ? 0 : null) };
  function options() {
    const coverage = commonHours({ hourly: sky }, { hourly: air });
    assert.equal(coverage.through, bjt("2026-12-13T20:00"));
    return eventOptions({ ...coverage, places: [sh] }, now);
  }
  assert.equal(Object.keys(options()).length, 10);
  sky.cloud_cover_low_gfs_global[6] = null;
  sky.relative_humidity_500hPa_ecmwf_ifs025[17] = null;
  air.aerosol_optical_depth[24 + 7 - 1] = null;
  assert.deepEqual(Object.keys(options()).slice(0, 2), ["set_2", "rise_3"]);
  air.aerosol_optical_depth.fill(null);
  assert.equal(commonHours({ hourly: sky }, { hourly: air }).hours.size, 0);
});

test("地图截止时刻落在区域日出期间时，只遮掉超时的格点", () => {
  const through = bjt("2026-12-14T08:00");
  const { sections } = mapSections("中东", "2026-12-14", "rise", 2, through);
  assert.ok(sections.some((s) => s.time === null && !s.points.length));
  assert.ok(sections.some((s) => s.time && s.points.length === 7));
  assert.ok(sections.every((s) => s.time === null || s.time <= through));
});

test("地图取 GFS 两套网格共同起报，必要时读取 EC 前一长时次", async (t) => {
  const ref = "2026-12-08T12:00:00.000Z";
  const recent = "2026-12-08T18:00:00.000Z";
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const domain = url.split("/")[4];
    const older = url.endsWith("1200Z/meta.json");
    seen.push([domain, older]);
    const useLast = !older && ["ncep_gfs025", "ecmwf_ifs025"].includes(domain);
    const end = domain === "cams_global" ? "2026-12-13T12:00:00Z"
      : useLast ? "2026-12-12T18:00:00Z" : "2026-12-18T12:00:00Z";
    return Response.json({ reference_time: useLast ? recent : ref,
      valid_times: [end], variables: ["sample"] });
  });
  assert.equal((await mapCoverage()).through, bjt("2026-12-13T20:00"));
  assert.ok(seen.some(([d, old]) => d === "ncep_gfs025" && old));
  assert.ok(seen.some(([d, old]) => d === "ecmwf_ifs025" && old));
});

test("GFS 第 120 小时后使用三小时间隔，仍拒绝真正的缺帧", () => {
  const run = bjt("2026-12-08T20:00");
  const gap = (hours, domain = "ncep_gfs025") =>
    hasTimeGap(domain, run, hours.map((h) => run + h * 3600));
  assert.equal(gap([119, 120, 123, 126]), false);
  assert.equal(gap([118, 120, 123]), true);
  assert.equal(gap([120, 126], "ncep_gfs013"), true);
  assert.equal(gap([120, 123], "cams_global"), true);
});
