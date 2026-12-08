"use client";
import { useEffect, useRef, useMemo, useState } from "react";
import { api, eventDate, useData } from "./shared";
import { useSpatialGraphic } from "./use-spatial-graphic";
import { paintSection, humidityBands } from "../lib/sky/section-drawing.mjs";
import { paintForecastMap } from "../lib/sky/map-drawing.mjs";

const rhGradient = humidityBands
  .map(
    ([start, color], i) =>
      color + " " + start + "% " + (humidityBands[i + 1]?.[0] ?? 100) + "%",
  )
  .join(",");
function HumidityKey() {
  const ticks = [0, 20, 40, 60, 80, 90, 100];
  return (
    <div className="humidity-key" aria-label="相对湿度色标 0% 到 100%">
      <div className="rh-strip" style={{ "--rh-colors": rhGradient }} />
      <div className="rh-ticks">
        {ticks.map((n) => (
          <span key={n} style={{ "--pos": n + "%" }}>
            {n}
          </span>
        ))}
      </div>
      <span className="rh-unit">RH %</span>
    </div>
  );
}
function useDrawing(ref, paint, deps) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let last = 0;
    function draw() {
      const width = canvas.clientWidth;
      if (!width || width === last) return;
      last = width;
      paint(canvas, width);
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, deps);
}
function MainPlot({ data }) {
  const ref = useRef(null);
  useDrawing(ref, (canvas, w) => paintSection(canvas, w, data), [data]);
  return (
    <canvas
      ref={ref}
      className="section-canvas"
      role="img"
      aria-label="沿太阳方向的相对湿度填色、气温等值线、地形和观测仰角参考线"
    />
  );
}
function LocationInset({ section, geography }) {
  const ref = useRef(null),
    { lat, lon } = section;
  useDrawing(
    ref,
    (canvas, w) => {
      const bounds = [lon - 2.7, lat - 1.75, lon + 2.7, lat + 1.75];
      const layout = paintForecastMap(
        canvas,
        w,
        bounds,
        geography,
        null,
        geography.cities,
      );
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.beginPath();
      ctx.rect(layout.left, layout.top, layout.pw, layout.ph);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(layout.x(lon), layout.y(lat));
      section.columns
        .filter((c) => c.km >= 0)
        .forEach((c) => ctx.lineTo(layout.x(c.lon), layout.y(c.lat)));
      ctx.strokeStyle = "#c8302e";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(layout.x(lon), layout.y(lat), 3.7, 0, Math.PI * 2);
      ctx.fillStyle = "#c8302e";
      ctx.fill();
      ctx.restore();
    },
    [section, geography],
  );
  return (
    <div>
      <div className="mini-title">观测点与太阳方向</div>
      <canvas ref={ref} role="img" aria-label="红点为观测地点，红线指向太阳" />
    </div>
  );
}
function LightCurve({ series }) {
  if (series.length < 2) return null;
  const max = Math.max(0.05, ...series.map((s) => s.value)) * 1.1;
  const x = (i) => 30 + (184 * i) / (series.length - 1),
    y = (v) => 58 - (50 * v) / max;
  return (
    <div className="light-curve">
      <div className="mini-title">霞光时序</div>
      <svg
        viewBox="0 0 226 84"
        role="img"
        aria-label="太阳事件前后各 24 分钟的模型霞光强度"
      >
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <path d={`M30 ${y(t * max)}h184`} stroke="#d1d7dc" />
            <text x="26" y={y(t * max) + 3} textAnchor="end">
              {(t * max).toFixed(2)}
            </text>
          </g>
        ))}
        <path d="M30 8V58H214" fill="none" stroke="#6d747b" />
        <path d="M122 8V58" stroke="#a7a9ac" strokeDasharray="3 3" />
        <polyline
          points={series.map((s, i) => x(i) + "," + y(s.value)).join(" ")}
          fill="none"
          stroke="#ad3a50"
          strokeWidth="2"
        />
        {[-24, 0, 24].map((t, i) => (
          <text key={t} x={30 + i * 92} y="73" textAnchor="middle">
            {t > 0 ? "+" : ""}
            {t} 分
          </text>
        ))}
      </svg>
    </div>
  );
}

export function SectionPlot({ data: point, selection }) {
  const [revision, retry] = useState(0);
  const lookup = useData(
    point?.status === "ready" ? null : api("place", { city: selection.city }),
  );
  const here = point?.status === "ready" ? point : lookup.data?.place;
  const lat = here?.lat,
    lon = here?.lon,
    run = point?.run ?? null;
  const date = point?.date || eventDate(selection.event);
  const event = selection.event.startsWith("rise") ? "rise" : "set",
    model = selection.model;
  const args = useMemo(
    () => ({ lat, lon, model, date, event, run }),
    [lat, lon, model, date, event, run],
  );
  const state = useSpatialGraphic(
    Number.isFinite(lat) && Number.isFinite(lon) ? "section" : null,
    args,
    revision,
  );
  const geo = useData("east-asia.json"),
    s = state.data;
  const displayName = point?.city || here?.name || selection.city;
  if (!s)
    return (
      <p role="status">
        {state.error || lookup.error || state.progress || "正在定位大气截面…"}{" "}
        {state.error && (
          <button className="pale small" onClick={() => retry((n) => n + 1)}>
            重新读取
          </button>
        )}
      </p>
    );
  const local = s.columns.find((c) => c.km === 0);
  const time = new Date(s.time * 1000 + 8 * 3600000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
  return (
    <>
      <figure className="weather-paper section-paper">
        <figcaption>大气温度与相对湿度垂直剖面图</figcaption>
        <div className="figure-meta">
          {displayName} · {event === "set" ? "日落" : "日出"} · {time} 北京时间
          · {model === "EC" ? "ECMWF IFS" : "NCEP GFS"}
        </div>
        <div className="section-layout">
          <div className="section-main">
            <HumidityKey />
            <MainPlot data={s} />
          </div>
          <aside className="section-sidebar">
            {geo.data && lon >= 87 && lon <= 142 && lat >= 18 && lat <= 52 && (
              <LocationInset section={s} geography={geo.data} />
            )}
            <dl>
              <dt>经纬度</dt>
              <dd>
                {Math.abs(lat).toFixed(2)}°{lat >= 0 ? "N" : "S"}，
                {Math.abs(lon).toFixed(2)}°{lon >= 0 ? "E" : "W"}
              </dd>
              <dt>太阳方位角</dt>
              <dd>{s.az.toFixed(1)}°</dd>
              <dt>模式地形</dt>
              <dd>
                {Number.isFinite(local.elevation)
                  ? Math.round(local.elevation) + " m"
                  : "缺测"}
              </dd>
              <dt>AOD 550 nm</dt>
              <dd>
                {Number.isFinite(local.aod) ? local.aod.toFixed(3) : "缺测"}
              </dd>
              <dt>模式起报</dt>
              <dd>{s.run.slice(5, 13).replace("T", " ")} UTC</dd>
            </dl>
            <LightCurve series={s.series} />
          </aside>
        </div>
      </figure>
      <p className="chart-footnote">
        0 km
        为观测点，正方向朝向太阳。底色为相对湿度，绿蓝色越深，空气越湿。气温等值线每
        5 °C 一条，粗实线为 0 °C，粗虚线为 −20
        °C。观测点的蓝竖线标出相对湿度达到 90%
        的湿层。灰色为地形，斜线网纹为缺测。
      </p>
      <p className="chart-footnote">
        沿线每 25 km
        从模式取一个剖面，再在相邻点和气压层间插值。浅灰弧线为观测仰角，红线为按
        1.5 km 尺度高度估算的上方剩余 AOD。
      </p>
    </>
  );
}
