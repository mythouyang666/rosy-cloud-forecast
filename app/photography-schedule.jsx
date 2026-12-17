import { useMemo } from "react";
import { photographyTimes } from "../lib/sky/photography.mjs";

export function PhotographySchedule({ place, date, event, forecast, error }) {
  const phase = event.startsWith("rise") ? "rise" : "set";
  const times = useMemo(
    () => place && photographyTimes(place, date, phase),
    [place?.lat, place?.lon, date, phase],
  );
  if (!times) return null;

  const ready = forecast?.status === "ready" && forecast.date === date && forecast.event === phase;
  const [start, end] = ready && forecast.windowTimes ? forecast.windowTimes : [];
  const rows = times.map((row) => {
    if (row.id !== "glow") return row;
    const text = ready
      ? forecast.window
      : error || forecast?.status === "missing" ? "暂无预报资料" : "正在计算…";
    return { ...row, start, end, text };
  });
  const stamps = rows.flatMap((r) => [r.start, r.end]).filter(Number.isFinite);
  const first = Math.min(...stamps);
  const span = Math.max(...stamps) - first;
  return (
    <section className="box photo-schedule" aria-labelledby="photo-title">
      <div className="cap">
        <h2 id="photo-title">摄影时间表</h2>
        <span>{place.name} · {date} {phase === "rise" ? "日出" : "日落"} · 北京时间</span>
      </div>
      <dl>
        {rows.map((row) => (
          <div className={"photo-row photo-" + row.id} key={row.id}>
            <dt>{row.label}</dt>
            <dd aria-live={row.id === "glow" ? "polite" : undefined}>
              {span > 0 && Number.isFinite(row.start) && (
                <span className="photo-track" aria-hidden="true">
                  <span style={{
                    left: ((row.start - first) * 100) / span + "%",
                    width: ((row.end - row.start) * 100) / span + "%",
                  }} />
                </span>
              )}
              <span className="photo-clock">{row.text}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="photo-note">
        蓝调按太阳高度 −6° 至 −4°，金色时刻按 −4° 至 +6° 计算。
        火烧云时段由{forecast?.cached ? "缓存的" : ""}所选模式的云层受光情况估算，可能与其他时段重叠。
      </p>
    </section>
  );
}
