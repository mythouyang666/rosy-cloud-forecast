"use client";
import { useState, useEffect, useRef, useMemo } from "react";
import {
  Box,
  Notice,
  EventSelect,
  ModelSelect,
  useData,
  isEvent,
  eventLabel,
  eventDate,
} from "./shared";
import { useForecastWindow } from "./use-forecast-window";
import { unpackGrid } from "../lib/sky/map-cache.mjs";
import { regions } from "../lib/sky/regions.mjs";
import {
  bands,
  barTicks,
  gridValue,
  paintForecastMap,
} from "../lib/sky/map-drawing.mjs";
import { useSpatialGraphic } from "./use-spatial-graphic";
const groups = {
  中东: [
    ["上海", 31.23, 121.47],
    ["南京", 32.06, 118.8],
    ["苏州", 31.3, 120.59],
    ["杭州", 30.27, 120.15],
  ],
  东北: [
    ["沈阳", 41.8, 123.43],
    ["长春", 43.82, 125.32],
    ["哈尔滨", 45.8, 126.54],
    ["大连", 38.91, 121.61],
  ],
  西南: [
    ["昆明", 25.04, 102.71],
    ["德钦", 28.49, 98.91],
    ["成都", 30.67, 104.06],
    ["重庆", 29.56, 106.55],
  ],
  南海: [
    ["香港", 22.28, 114.17],
    ["深圳", 22.55, 114.06],
    ["广州", 23.13, 113.26],
    ["海口", 20.04, 110.32],
  ],
  西北: [
    ["西安", 34.26, 108.94],
    ["兰州", 36.06, 103.83],
    ["西宁", 36.62, 101.78],
    ["乌鲁木齐", 43.83, 87.62],
  ],
  日本: [
    ["东京", 35.68, 139.69],
    ["大阪", 34.69, 135.5],
    ["首尔", 37.57, 126.98],
    ["釜山", 35.18, 129.08],
  ],
};

function ColorBar() {
  return (
    <div
      className="map-scale"
      aria-label="火烧云鲜艳度指数，刻度从 0 到 2.50 及以上"
    >
      <div className="map-scale-bands">
        {bands.map(([start, color], i) => (
          <span
            key={start}
            style={{
              width: ((bands[i + 1]?.[0] ?? 2.5) - start) * 40 + "%",
              background: color,
            }}
          />
        ))}
      </div>
      <div className="map-scale-ticks">
        {barTicks.map((t) => (
          <span key={t} style={{ left: t * 40 + "%" }}>
            {t.toFixed(2)}
          </span>
        ))}
      </div>
      <div className="scale-name">火烧云鲜艳度指数</div>
    </div>
  );
}
function MapFigure({ bounds, geo, grid, cities, onPick }) {
  const ref = useRef(null),
    layout = useRef(null);
  const labels = useMemo(() => {
    if (!geo) return [];
    const priority = cities.map(([name, lat, lon]) => ({
      name,
      lat,
      lon,
      rank: 1,
    }));
    const names = new Set(priority.map((c) => c.name));
    return [
      ...priority,
      ...geo.cities.filter((c) => !names.has(c.name.replace(/市$/, ""))),
    ];
  }, [geo, cities]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !geo) return;
    const draw = () => {
      if (canvas.clientWidth > 0)
        layout.current = paintForecastMap(
          canvas,
          canvas.clientWidth,
          bounds,
          geo,
          grid,
          labels,
        );
    };
    draw();
    let lastWidth = canvas.clientWidth;
    const observer = new ResizeObserver(() => {
      if (canvas.clientWidth !== lastWidth) {
        lastWidth = canvas.clientWidth;
        draw();
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [bounds, geo, grid, labels]);
  const pick = (e) => {
    if (!grid || !layout.current) return;
    const r = ref.current.getBoundingClientRect(),
      l = layout.current;
    const lon = l.lon(e.clientX - r.left),
      lat = l.lat(e.clientY - r.top);
    if (
      lon < bounds[0] ||
      lon > bounds[2] ||
      lat < bounds[1] ||
      lat > bounds[3]
    )
      return;
    onPick({ lon, lat, value: gridValue(grid, lon, lat) });
  };
  return (
    <canvas
      className="forecast-geography"
      ref={ref}
      onClick={pick}
      role="img"
      aria-label="城市、省界和河湖底图上的火烧云鲜艳度分布，经度向右增加，纬度向上增加"
    />
  );
}
export function MapView() {
  const [region, setRegion] = useState("中东"),
    [event, setEvent] = useState("set_1"),
    [model, setModel] = useState("GFS"),
    [revision, bump] = useState(0),
    [initialized, setInitialized] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(location.search),
      choice = p.get("event"),
      m = p.get("model"),
      city = p.get("city") || "";
    if (isEvent(choice)) setEvent(choice);
    if (m === "EC") setModel(m);
    if (p.has("region") && Object.hasOwn(groups, p.get("region"))) {
      setRegion(p.get("region"));
      setInitialized(true);
      return;
    }
    const match = Object.entries(groups).find(([, places]) =>
      places.some(([name]) => city.includes(name)),
    );
    if (match) setRegion(match[0]);
    setInitialized(true);
  }, []);

  const [picked, setPicked] = useState(null);
  const range = useForecastWindow({ region, event });
  const date = eventDate(event);
  useEffect(() => {
    if (!initialized) return;
    const query = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries({ event, region, model })) query.set(k, v);
    history.replaceState(null, "", location.pathname + "?" + query);
  }, [initialized, event, region, model]);
  const phase = event.startsWith("rise") ? "rise" : "set";
  const key = [region, date, phase, model].join("/");
  const endOfDay = Date.parse(date + "T23:59:59+08:00") / 1000;
  const through = range.through < endOfDay ? range.through : undefined;
  const params = useMemo(
    () => ({ region, date, event: phase, model, through }),
    [region, date, phase, model, through],
  );
  const cached = useMemo(
    () => unpackGrid(range.bundle, params),
    [range.bundle, params, range.checkedAt],
  );
  const graphic = useSpatialGraphic(
    initialized && range.canRequest && !cached ? "map" : null, params, revision,
  );
  const state = range.unavailable
    ? { error: "所选时段缺少完整资料，请选择其他日出或日落。" }
    : graphic;
  const geo = useData("east-asia.json"),
    grid = cached || state.data,
    cities = groups[region];
  const selected = picked?.key === key ? picked : null;
  const valid = grid?.cells.filter((c) => Number.isFinite(c.score)).length;
  const colored = grid?.cells.filter((c) => c.score >= bands[1][0]).length;
  const regionName =
    region === "中东" ? "中东部" : region === "日本" ? "日韩" : region;
  return (
    <>
      <Notice message={range.message} />
      <div className="toolbar wrap">
        <button onClick={() => bump((x) => x + 1)}>提交</button>
        <EventSelect range={range} value={event} onChange={setEvent} />
        <select
          aria-label="地区"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        >
          {Object.keys(groups).map((key) => (
            <option value={key} key={key}>
              {key === "日本"
                ? "海外：日韩"
                : "地区：" + (key === "中东" ? "中东部" : key)}
            </option>
          ))}
        </select>
        <ModelSelect value={model} onChange={setModel} />
      </div>

      <Box
        title={regionName + "　" + eventLabel(event) + "　" + model + " 火烧云地图"}
      >
        <figure className="weather-paper region-paper">
          <figcaption>
            {date}　{phase === "rise" ? "日出" : "日落"}　火烧云鲜艳程度指数分布
          </figcaption>
          <div className="figure-meta">
            {regionName} · {model === "EC" ? "ECMWF IFS" : "NCEP GFS"}
            {grid?.run
              ? " · 起报 " + grid.run.slice(0, 13).replace("T", " ") + " UTC"
              : ""}
            {grid?.precomputed ? " · 预计算" : ""}
          </div>
          <div className="geo-frame">
            <MapFigure
              bounds={regions[region]}
              geo={geo.data}
              grid={grid}
              cities={cities}
              onPick={(p) => setPicked({ ...p, key })}
            />
            {(!grid || !geo.data) && (
              <p className="figure-status" role="status">
                {geo.error ||
                  state.error ||
                  state.progress ||
                  "正在读取地图…"}
              </p>
            )}
          </div>
          <ColorBar />
        </figure>
        {grid && (
          <p className="chart-footnote">
            预报网格 {grid.stepLon.toFixed(2)}° × {grid.stepLat.toFixed(2)}
            °，格点间插值绘制等值线。指数低于 {
              bands[1][0]
            } 的区域透出底图。本图 {colored} / {valid} 个有效格点达到着色起点。
            {valid < grid.cells.length ? "斜线区缺资料。" : ""}
            点击图中位置可查看指数。色标数值越大，模式预期的霞光越鲜艳。
          </p>
        )}
        {selected && grid && (
          <p aria-live="polite" className="map-inspect">
            {selected.lat.toFixed(2)}°N，{selected.lon.toFixed(2)}°E　
            {selected.value === null
              ? "缺资料"
              : "鲜艳度 " + selected.value.toFixed(3)}
            　
            <a
              href={
                "detailed/?" +
                new URLSearchParams({
                  city: selected.lat.toFixed(3) + "," + selected.lon.toFixed(3),
                  model,
                  event,
                })
              }
            >
              该点详细预报
            </a>
          </p>
        )}
        <p className="chart-credit">
          地理底图 <a href="https://www.naturalearthdata.com/">Natural Earth</a>{" "}
          · 云场 {model === "EC" ? "ECMWF" : "NOAA"} · 气溶胶 CAMS
        </p>
        <p>
          {cities.map(([name, lat, lon]) => (
            <a
              key={name}
              className="city-link"
              href={
                "detailed/?" +
                new URLSearchParams({
                  city: region === "日本" ? lat + "," + lon : name,
                  model,
                  event,
                })
              }
            >
              {name}
            </a>
          ))}
        </p>
      </Box>
    </>
  );
}
