import { solarCrossing, solarEvent, timeRange } from "./engine.mjs";

// Keep the twilight on the same side of solar noon as the chosen event,
// even when the Beijing calendar day changes in the middle of the session.
export function photographyTimes(place, date, event) {
  const morning = event === "rise";
  const sun = solarEvent(place, date, event);
  const midnight = Date.parse(date + "T00:00:00+08:00") / 1000;
  function crossing(altitude) {
    if (sun === null) {
      return solarCrossing(place, event, altitude, midnight, midnight + 86400);
    }
    const earlier = morning === (altitude < -0.833);
    const start = earlier ? sun - 43200 : sun;
    return solarCrossing(place, event, altitude, start, start + 43200);
  }

  const [dark, nautical, civil, blue, gold] = [-18, -12, -6, -4, 6].map(crossing);
  function interval(id, label, lower, upper) {
    const [start, end] = morning ? [lower, upper] : [upper, lower];
    if (start === null || end === null || end < start) {
      return { id, label, text: "无完整时段" };
    }
    return { id, label, start, end, text: timeRange(start, end, date) };
  }
  const rows = [
    interval("astro", morning ? "天文晨光" : "天文暮光", dark, nautical),
    interval("nautical", morning ? "航海晨光" : "航海暮光", nautical, civil),
    interval("blue", morning ? "清晨蓝调" : "傍晚蓝调", civil, blue),
    { id: "glow", label: "火烧云" },
    {
      id: "sun",
      label: morning ? "日出" : "日落",
      start: sun,
      end: sun,
      text: sun === null ? "当天无此事件" : timeRange(sun, sun, date),
    },
    interval("gold", "金色时刻", blue, gold),
  ];
  return morning ? rows : rows.reverse();
}
