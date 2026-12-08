"use client";
import { useState } from "react";
import { distances } from "../lib/sky/engine.mjs";
import { api, Box, DataStatus, useData, origin } from "./shared";

const tutorial =
  origin + "/halo/posts/2026/huo-shao-yun-yu-bao-jiao-cheng-zhang-jie-";
export { SectionPlot } from "./atmosphere-section";
export { MapView } from "./forecast-map";
export function ModelComparison({ current, selection }) {
  const [open, set] = useState(false),
    other = selection.model === "GFS" ? "EC" : "GFS";
  const state = useData(
    open ? api("forecast", { ...selection, model: other }) : null,
  );
  if (!open)
    return (
      <button className="pale small" onClick={() => set(true)}>
        与 {other} 对照
      </button>
    );
  if (!state.data) return <DataStatus state={state} />;
  const b = state.data;
  if (b.status !== "ready") return <p>{other} 尚无可比较的预报。</p>;
  const names = Object.keys(palette),
    gap = Math.abs(names.indexOf(b.verdict) - names.indexOf(current.verdict));
  return (
    <section>
      <h3>两模式对照</h3>
      <p>
        {selection.model} 预报{current.verdict}，{other} 预报{b.verdict}。
        {gap === 0
          ? "两种模式的等级一致。"
          : gap === 1
            ? "两种模式相差一档。"
            : "两种模式分歧明显，观赏条件不确定。"}
      </p>
      <small>均使用同地点、同一日出或日落。共同偏差仍可能影响两个模式。</small>
    </section>
  );
}
function Matrices({ v }) {
  const groups = v.groups.filter((g) => g.count > 0);
  const [idx, set] = useState(0);
  const selected = groups[idx];
  if (!selected) return null;
  const n = selected.confusion,
    cs = v.classes;
  return (
    <div className="stack">
      <label>
        混淆矩阵样本　
        <select
          aria-label="混淆矩阵样本"
          value={idx}
          onChange={(e) => set(+e.target.value)}
        >
          {groups.map((g, i) => (
            <option key={i} value={i}>
              {v.windows.find((w) => w.id === g.window)?.start} · {g.model} ·{" "}
              {g.count} 次
            </option>
          ))}
        </select>
      </label>
      <div className="twocol">
        {[false, true].map((byTruth) => (
          <figure className="matrix-figure" key={String(byTruth)}>
            <figcaption>
              {byTruth ? "按观测等级归一化" : "按预报等级归一化"}
            </figcaption>
            <div className="scroller">
              <table className="matrix">
                <thead>
                  <tr>
                    <th>实况／预报</th>
                    {cs.map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {n.map((row, i) => (
                    <tr key={i}>
                      <th>{cs[i]}</th>
                      {row.map((count, j) => {
                        const total = byTruth
                          ? row.reduce((v, x) => v + x, 0)
                          : n.reduce((v, r) => v + r[j], 0);
                        return (
                          <td
                            key={j}
                            title={count + " / " + total}
                            style={{
                              background: total
                                ? "rgba(37,105,166," +
                                  (0.08 + (0.9 * count) / total) +
                                  ")"
                                : undefined,
                            }}
                          >
                            {total
                              ? Math.round((count / total) * 100) + "%"
                              : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        ))}
      </div>
    </div>
  );
}
function Verification({ compact }) {
  const s = useData("verification.json");
  if (!s.data) return <DataStatus state={s} />;
  const v = s.data;
  const reference = v.aggregates?.find(
    (g) => g.year === "2023" && g.model === "GFS",
  );
  return (
    <div className="stack explain">
      {reference && (
        <p>
          <strong>上海 GFS 历史检验</strong>　六档完全命中 {reference.exact}/
          {reference.count}，相差至多一档 {reference.withinOne}/
          {reference.count}。这批样本中，始终预报“基本不烧”可命中{" "}
          {reference.majority}/{reference.count}。旧版在这批样本中尚未超过这一基线。
        </p>
      )}
      <p>
        下表为采样加密前的上海历史回算。完全命中表示预报与实况等级相同，相差一档以内另列统计。新版 {distances.length} 点采样的准确率仍待实况检验。
      </p>
      <div className="scroller">
        <table>
          <thead>
            <tr>
              <th>样本期 / 模式</th>
              <th>可评分 / 有实况</th>
              <th>完全命中</th>
              <th>相差至多一档</th>
              <th>多数类基线</th>
            </tr>
          </thead>
          <tbody>
            {v.groups.map((g) => {
              const win = v.windows.find((w) => w.id === g.window);
              return (
                <tr key={g.window + g.model}>
                  <td>
                    {win?.start} 至 {win?.end} · {g.model}
                  </td>
                  <td>
                    {g.count} / {g.labeled}
                  </td>
                  <td>{g.count ? g.exact + " / " + g.count : "—"}</td>
                  <td>{g.count ? g.withinOne + " / " + g.count : "—"}</td>
                  <td>{g.count ? g.majority + " / " + g.count : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Matrices v={v} />
      <p className="note">
        多数类基线为此组样本全部预测成最常见实况等级时的命中数。缺少模式廓线或实况的时次不计入分母。小样本不足以推断其他城市的命中率。
      </p>
      {compact ? (
        <a href="reanalysis/">查看逐次结果</a>
      ) : (
        <details>
          <summary>逐次实况与独立预报</summary>
          <div className="scroller">
            <table>
              <thead>
                <tr>
                  <th>日期</th>
                  <th>时段</th>
                  <th>模式</th>
                  <th>实况</th>
                  <th>独立预报</th>
                </tr>
              </thead>
              <tbody>
                {v.results.map((r, i) => (
                  <tr key={i}>
                    <td>{r.date}</td>
                    <td>{r.event === "rise" ? "日出" : "日落"}</td>
                    <td>{r.model}</td>
                    <td>{r.actual || "未记录"}</td>
                    <td>{r.verdict || "缺少资料"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
export function Accuracy({ compact = false }) {
  return compact ? (
    <Verification compact />
  ) : (
    <>
      <Box title="独立预报准确率">
        <Verification />
      </Box>
    </>
  );
}
const modelsrc = "https://open-meteo.com/en/docs/";
export function Method() {
  return (
    <>
      <Box title="火烧云预报方法">
        <div className="stack">
          <p>
            从观测地点沿日出或日落方向，在 {distances.join("、")} 公里处共取 {distances.length} 个样点。每点读取所选模式的气压层高度、云量或相对湿度，结合低、中、高云和
            CAMS 气溶胶光学厚度，重建朝向太阳的大气截面。
          </p>
          <p>
            按每三分钟一次的太阳位置，从目标云底向太阳方向追踪光线。运算计入地球曲率、采样地形、沿途云层遮挡及红蓝两波段消光，再估算照亮的云能否从地面看见。连续
            49 分钟窗口内的最强亮度与持续时间共同决定鲜艳度。
          </p>
          <p>
            本实现采用近似的两波段传输、经验云重叠长度及 1.5 km
            气溶胶尺度高度。原站未在所查资料中给出业务内核完整源码或定标系数。独立评分和分级采用本网站的固定参数；云相态、粒径、城市局部雾及山峰边缘仍会带来误差。
          </p>
          <p>
            <a href={tutorial + "yi/"}>作者教程 · 几何与光谱消光</a>　
            <a href={tutorial + "si/"}>作者教程 · 预报实战</a>
          </p>
        </div>
      </Box>
      <Box title="数据来源">
        <p>
          <a href={modelsrc + "gfs-api"}>NOAA GFS</a>　
          <a href={modelsrc + "ecmwf-api"}>ECMWF IFS</a>　
          <a href={modelsrc + "air-quality-api"}>CAMS Global</a>　
          <a href="https://open-meteo.com/">Open-Meteo</a>
        </p>
        <p>
          天气模式按固定起报批次优先读取，滚动资料会标明起报时次未提供。CAMS AOD
          是 550 nm 的整层气溶胶光学厚度。EC
          的气压层云量可由湿度估算。云底是模式网格尺度的近似。
        </p>
      </Box>
    </>
  );
}
