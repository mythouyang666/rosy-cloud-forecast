"use client";
import { useEffect, useState } from "react";
import { origin, isEvent, eventDate, eventLabel } from "../lib/sky/forecast.mjs";
export { origin, isEvent, eventDate, eventLabel };
export function useData(path) {
  const [state, set] = useState({ path: null, data: null, error: "" });
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    const request = readData(path, abort.signal);
    request
      .then((data) => {
        if (!abort.signal.aborted) set({ path, data, error: "" });
      })
      .catch((e) => {
        if (!abort.signal.aborted) set({ path, data: null, error: e.message });
      });
    return () => abort.abort();
  }, [path]);
  return state.path === path ? state : { data: null, error: "" };
}
export const api = (action, params = {}) =>
  "?" + new URLSearchParams({ action, ...params });

async function readData(path, signal) {
  if (path.startsWith("?")) {
    const params = new URLSearchParams(path);
    const action = params.get("action");
    if (action === "cities" || action === "place") {
      const { searchPlaces, resolvePlace } = await import("../lib/sky/places.mjs");
      const city = params.get("city");
      return action === "cities" ? { cities: await searchPlaces(city) } : { place: await resolvePlace(city) };
    }
    const { browserForecast } = await import("../lib/sky/browser-forecast.mjs");
    return browserForecast(params);
  }
  const response = await fetch(new URL(path, document.baseURI), { signal });
  if (!response.ok) throw new Error("暂时无法读取资料。");
  return response.json();
}
export function Box({ title, children }) {
  return (
    <section className="box">
      {title && (
        <div className="cap">
          <h2>{title}</h2>
        </div>
      )}
      <div className="pad">{children}</div>
    </section>
  );
}
export function Notice({ message }) {
  return (
    <section className="notice">
      <p>
        火烧云分析用大气截面图（主要城市）。云况取自 NCEP-GFS 或
        ECMWF，气溶胶取自
        CAMS。沿日出、日落方向计算云层受光和遮挡，给出本地点的朝霞与晚霞预报。模式随新资料更新，起报时间以预报表为准，日出日落均使用北京时间。
      </p>
      {message && <p className="forecast-range" role="status">{message}</p>}
    </section>
  );
}
export function EventSelect({ value, onChange, range }) {
  return (
    <select
      aria-label="预报时段"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {!Object.hasOwn(range.options, value) && (
        <option value={value} disabled>
          {eventLabel(value)}{range.unavailable ? "（缺资料）" : ""}
        </option>
      )}
      {Object.entries(range.options).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
}
export function ModelSelect({ value, onChange }) {
  return (
    <select
      aria-label="数据源"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="GFS">数据源: GFS</option>
      <option value="EC">数据源: EC</option>
    </select>
  );
}
export function Readout({ label, children, emphasis }) {
  return (
    <div className="row">
      <strong>{label}</strong>
      <span className={emphasis ? "conclusion" : ""}>{children}</span>
    </div>
  );
}
export function DataStatus({ state }) {
  return (
    <p role="status" className={state.error ? "error" : ""}>
      {state.error || "正在读取数据…"}
    </p>
  );
}
export function useQuerySelection() {
  return useState(() => {
    const p = new URLSearchParams(location.search);
    return {
      city: p.get("city") || "上海",
      model: p.get("model") === "EC" ? "EC" : "GFS",
      event: isEvent(p.get("event")) ? p.get("event") : "set_1",
    };
  });
}
export function SourceCredits() {
  return (
    <footer>
      朝晚霞预报　·　独立复现
      <br />
      数值预报 <a href="https://open-meteo.com/en/docs/gfs-api">
        NOAA GFS
      </a> / <a href="https://open-meteo.com/en/docs/ecmwf-api">ECMWF IFS</a>
      　气溶胶{" "}
      <a href="https://open-meteo.com/en/docs/air-quality-api">
        CAMS / Open-Meteo
      </a>
      　地名 <a href="https://www.geonames.org/">GeoNames</a>（CC BY 4.0）／©{" "}
      <a href="https://www.openstreetmap.org/copyright">OSM</a>　参考{" "}
      <a href={origin}>Sunsetbot</a>
    </footer>
  );
}
