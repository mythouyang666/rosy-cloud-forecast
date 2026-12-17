"use client";
import { useEffect, useState, useRef } from "react";
import { useForecastWindow } from "./use-forecast-window";
import { PhotographySchedule } from "./photography-schedule";
import { intensityGrades } from "../lib/sky/engine.mjs";
import { bands } from "../lib/sky/map-drawing.mjs";
import { aerosolGrade, aerosolGrades } from "../lib/sky/aerosol.mjs";
import {
  api,
  Box,
  Notice,
  Readout,
  EventSelect,
  ModelSelect,
  useData,
  useQuerySelection,
  eventDate,
  SourceCredits,
} from "./shared";
import {
  Accuracy,
  MapView,
  SectionPlot,
  ModelComparison,
  Method,
} from "./views";
const sections = [
  ["home", "主页"],
  ["detailed", "详情页"],
  ["map", "地图"],
  ["reanalysis", "准确率"],
];
function Nav({ section }) {
  const [open, set] = useState(false);
  return (
    <nav>
      <a className="brand-image" href="./" aria-label="主页">
        <img src="sunset-logo.jpg" alt="" />
      </a>
      <span className="nav-name">火烧云分析与预报</span>
      <button
        className="menu"
        aria-label="导航菜单"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        <span className="burger" aria-hidden="true" />
      </button>
      <div className={"navlinks" + (open ? " open" : "")}>
        {sections.map(([id, title]) => (
          <a
            key={id}
            href={id === "home" ? "./" : id + "/"}
            aria-current={id === section ? "page" : undefined}
          >
            {title}
          </a>
        ))}
      </div>
    </nav>
  );
}
function GradeTable({ grades, label, variable, precision }) {
  const format = (n) =>
    precision === undefined ? String(n) : n.toFixed(precision);
  return (
    <table className="grade-table" aria-label={label + "等级与数值对应表"}>
      <thead>
        <tr>
          <th scope="col">{label}等级</th>
          <th scope="col">{variable}数值范围</th>
        </tr>
      </thead>
      <tbody>
        {grades.map(({ min, label }, i) => {
          const next = grades[i + 1];
          return (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>
                {next
                  ? format(min) + " ≤ " + variable + " < " + format(next.min)
                  : variable + " ≥ " + format(min)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
function Sources() {
  return (
    <>
      <Box title="火烧云鲜艳度">
        <p>
          鲜艳度是本站估算的无量纲指数，综合受光云量、红蓝光的透过差和霞光持续时间。指数越高，预计霞色越鲜明。
        </p>
        <GradeTable
          grades={intensityGrades}
          label="鲜艳度"
          variable="指数"
          precision={3}
        />
        <p className="grade-explanation">
          地图从指数 {bands[1][0].toFixed(3)} 开始着色，这个数值落在「
          {intensityGrades.findLast((g) => g.min <= bands[1][0]).label}
          」档。低于起色值的位置仍可点图查看具体指数。
        </p>
      </Box>
      <Box title="AOD（气溶胶光学厚度/天空浑浊度）">
        <p>
          本站按 550 nm
          气溶胶光学厚度（AOD）划分六档。数值越小，气溶胶对光的削弱越少，天空通常越通透。日出和日落时，阳光斜穿大气，沿途的霾会改变照到云底的光，也会降低地面观赏时的清晰度。
        </p>
        <GradeTable grades={aerosolGrades} label="气溶胶" variable="AOD" />
      </Box>
    </>
  );
}
function CityForm({ selection, change, refresh, range }) {
  const [input, setInput] = useState(""),
    [term, setTerm] = useState(""),
    [show, setShow] = useState(false);
  const field = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), 220);
    return () => clearTimeout(timer);
  }, [input]);
  const choices =
    useData(show && term ? api("cities", { city: term }) : null).data?.cities ||
    [];
  const selectCity = (city) => {
    setInput("");
    setShow(false);
    change({ city });
    refresh();
  };
  const select = (patch) => {
    setShow(false);
    const q = input.trim();
    change({ ...patch, ...(q ? { city: q } : {}) });
    if (q) setInput("");
  };
  return (
    <form
      className="toolbar"
      onSubmit={(e) => {
        e.preventDefault();
        selectCity(input.trim() || selection.city);
      }}
    >
      <EventSelect
        value={selection.event}
        range={range}
        onChange={(event) => select({ event })}
      />
      <ModelSelect
        value={selection.model}
        onChange={(model) => select({ model })}
      />
      <button className="submit" type="submit">
        搜索
      </button>
      <div className="searchwrap">
        <input
          ref={field}
          aria-label="城市或纬度、经度"
          placeholder={selection.city}
          autoComplete="off"
          value={input}
          onFocus={() => setShow(true)}
          onChange={(e) => {
            setInput(e.target.value);
            setShow(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setShow(false);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.parentElement.contains(e.relatedTarget))
              setShow(false);
          }}
        />
        {show && input.trim() === term && choices.length > 0 && (
          <div className="suggestions">
            {choices.slice(0, 20).map((c) => (
              <button
                key={c.name + c.lat + c.lon}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectCity(c.name)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        className="clear"
        onClick={() => {
          setInput("");
          setTerm("");
          setShow(false);
          field.current?.focus();
        }}
      >
        清除
      </button>
    </form>
  );
}
function Forecast({ detailed = false }) {
  const [curr, setSel] = useQuerySelection(),
    [revision, setRevision] = useState(0),
    [expanded, setExpanded] = useState(false),
    [acc, setAcc] = useState(false);
  const range = useForecastWindow(curr);
  const forecast = useData(
    range.canRequest
      ? api("forecast", { ...curr, v: revision + "-" + range.checkedAt })
      : null,
  );
  const state = range.unavailable
    ? { error: "所选时段缺少完整资料，请选择其他日出或日落。" }
    : forecast;
  const d = state.data,
    ready = d?.status === "ready",
    qs = new URLSearchParams(curr).toString();
  const aerosol = ready ? aerosolGrade(d.aod) : null;
  const verdict = ready
    ? d.quality
    : state.error
      ? "暂时无法预报"
      : d?.verdict || "计算中…";
  const change = (patch) => {
    setExpanded(false);
    const next = { ...curr, ...patch };
    setSel(next);
    history.replaceState(
      null,
      "",
      location.pathname + "?" + new URLSearchParams(next),
    );
  };
  return (
    <>
      <Notice message={range.message} />
      <CityForm
        range={range}
        selection={curr}
        change={change}
        refresh={() => setRevision((x) => x + 1)}
      />
      <section className="box" aria-live="polite">
        <div className="cap">
          <h2>
            {d?.city || curr.city}{" "}
            {curr.event.startsWith("rise") ? "日出" : "日落"}
          </h2>
          <span>{ready ? d.time : eventDate(curr.event)}</span>
        </div>
        <div className="rows">
          <Readout label="起报时次">
            {ready
              ? (d.run
                  ? d.run.slice(0, 10).replaceAll("-", "") +
                    d.run.slice(11, 13) +
                    "z"
                  : "滚动预报（起报未标注）") + (d.cached ? " · 缓存" : "")
              : "—"}
          </Readout>
          <Readout label="预报模型">
            {curr.model === "GFS" ? "NCEP-GFS" : "ECMWF IFS"}
          </Readout>
          <Readout label="鲜艳度" emphasis>
            {verdict}
          </Readout>
          <Readout label="气溶胶">
            {aerosol ? `${d.aod}（${aerosol}）` : "—"}
          </Readout>
          <Readout label="不确定性">
            <span className="dim">{ready ? "见详细预报" : "—"}</span>
          </Readout>
        </div>
        {state.error && (
          <p role="alert" className="pad error">
            {state.error}
          </p>
        )}
      </section>
      <div className="actions">
        <a className="button pale" href={"detailed/?" + qs}>
          详细预报
        </a>
        <button
          className="pale"
          onClick={() => setExpanded((x) => !x)}
          aria-expanded={expanded}
        >
          {expanded ? "收起截面" : "大气截面"}
        </button>
        <a className="button pale" href={"map/?" + qs}>
          预报地图
        </a>
      </div>
      {(expanded || detailed) && range.canRequest && (
        <Box title="大气截面">
          <SectionPlot data={d} selection={curr} />
        </Box>
      )}
      {detailed && (
        <Box title="详细预报">
          {ready ? (
            <div className="stack">
              <h3>{d.verdict}</h3>
              <p>{d.reason}</p>
              {d.cached && (
                <p>
                  上游暂时不可用，沿用同地、同时次、同模式的计算结果。计算时间{" "}
                  {d.checked}。
                </p>
              )}
              <Readout label="日出 / 日落方位">{d.az}°</Readout>
              <Readout label="预估观赏时段">{d.window}（北京时间）</Readout>
              <Readout label="坐标">
                {d.lat.toFixed(3)}° N，{d.lon.toFixed(3)}° E
              </Readout>
              <Readout label="云况资料">{d.modelId}</Readout>
              <Readout label="气溶胶资料">CAMS 全球 AOD，550 nm</Readout>
              <ModelComparison current={d} selection={curr} />
              <p className="note">
                薄云边界的位置、云底高度和山体遮挡都可能改变结果。切换上方模式可比较
                GFS 与 EC。窗口由事件附近的云场估算，分钟数为近似值。
              </p>
            </div>
          ) : (
            <p>
              {state.error || d?.verdict || "正在计算所选模式的截面和结论…"}
            </p>
          )}
        </Box>
      )}
      <PhotographySchedule
        place={ready ? { name: d.city, lat: d.lat, lon: d.lon } : range.place}
        date={range.date}
        event={curr.event}
        forecast={d}
        error={state.error}
      />
      <section className="box pad">
        <div className="between">
          <h2>准确率（Disclaimer）</h2>
          <button
            className="pale small"
            aria-expanded={acc}
            onClick={() => setAcc(!acc)}
          >
            {acc ? "收起" : "展开"}
          </button>
        </div>
        {acc && <Accuracy compact />}
      </section>
      <Sources />
      {detailed && (
        <details className="box pad">
          <summary>预报算法与资料来源</summary>
          <Method />
        </details>
      )}
    </>
  );
}
export default function Site({ section }) {
  return (
    <>
      <Nav section={section} />
      <main>
        {section === "home" || section === "detailed" ? (
          <Forecast detailed={section === "detailed"} />
        ) : section === "map" ? (
          <MapView />
        ) : (
          <Accuracy />
        )}
      </main>
      <SourceCredits />
    </>
  );
}
