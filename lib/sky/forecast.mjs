import { solarEvent } from "./engine.mjs";

export const origin = "https://sunsetbot.top";
export const categories = [
  "基本不烧",
  "微烧",
  "小烧",
  "小到中烧",
  "中到大烧",
  "大烧",
];
const dayMs = 86400000;
const clockOffset = 8 * 3600000;
export const isEvent = (id) => /^(rise|set)_[1-9]\d?$/.test(id);

export function eventDate(event, now = new Date()) {
  if (!isEvent(event)) throw new Error("无效的预报时段");
  const days = Number(event.split("_")[1]) - 1;
  return new Date(+now + clockOffset + days * dayMs).toISOString().slice(0, 10);
}

export function eventLabel(id, now) {
  const date = eventDate(id, now);
  const day = Number(id.split("_")[1]);
  const label = day === 1 ? "今天" : day === 2 ? "明天" : date.slice(5).replace("-", "/") + " ";
  return label + (id.startsWith("rise") ? "日出" : "日落");
}

// All horizons are UTC seconds. Preserve a partial last day, including sunrise
// on the previous UTC date. A point needs both hours surrounding its event.
export function eventOptions({ places, through, hours }, now = new Date()) {
  const start = Date.parse(eventDate("rise_1", now) + "T00:00:00+08:00");
  const events = {};
  for (let day = 1; start + (day - 1) * dayMs <= through * 1000; day++) {
    for (const phase of ["rise", "set"]) {
      const id = phase + "_" + day;
      const date = eventDate(id, now);
      if (places.some((place) => {
        const time = solarEvent(place, date, phase);
        return time !== null && time <= through && (!hours ||
          (hours.has(Math.floor(time / 3600) * 3600) &&
           hours.has(Math.ceil(time / 3600) * 3600)));
      })) events[id] = eventLabel(id, now);
    }
  }
  return events;
}
