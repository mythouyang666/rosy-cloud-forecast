// The browser reads the providers' public, CORS-enabled weather APIs directly.
// A query uses one transport from beginning to end. Provider limits are surfaced
// to the visitor. A short-lived result can be reused only for the same event.
import { eventDate } from "./forecast.mjs";
import { resolvePlace } from "./places.mjs";
import { forecastAt } from "./engine.mjs";
import { forecastRegion } from "./regional-forecast.mjs";
const running = new Map();
const recent = new Map();
const storageKey = "rosy-recent-v2";
async function loadPoint(params, date, phase, model) {
  const place = await resolvePlace(params.get("city") || "上海");
  const value = await forecastAt({
    place,
    date,
    event: phase,
    model,
  });
  return { ...value, requestedEvent: params.get("event") };
}
export async function browserForecast(params) {
  const relative = params.get("event"),
    action = params.get("action");
  const date = eventDate(relative),
    model = params.get("model"),
    phase = relative.startsWith("rise") ? "rise" : "set";
  const target = action === "grid" ? params.get("region") : params.get("city");
  const key = JSON.stringify([action, date, phase, model, target]);
  let stored = recent.get(key);
  const now = Date.now();
  if (!stored && action === "forecast") {
    try {
      const last = JSON.parse(sessionStorage.getItem(storageKey) || "[]");
      stored = last.find((item) => item.key === key);
    } catch {}
  }
  if (stored && now >= stored.time && now - stored.time < 300000)
    return stored.value;
  if (running.has(key)) return running.get(key);
  const get = async () => {
    try {
      const value =
        action === "grid"
          ? await forecastRegion(target, date, phase, model)
          : await loadPoint(params, date, phase, model);
      const item = { key, time: Date.now(), value };
      if (recent.size >= 32) recent.delete(recent.keys().next().value);
      recent.set(key, item);
      if (action === "forecast" && value.status === "ready") {
        try {
          const last = JSON.parse(
            sessionStorage.getItem(storageKey) || "[]",
          );
          const keep = last
            .filter((x) => x.key !== key && Date.now() - x.time < 10800000)
            .slice(0, 11);
          sessionStorage.setItem(
            storageKey,
            JSON.stringify([item, ...keep]),
          );
        } catch {}
      }
      return value;
    } catch (e) {
      if (
        action === "forecast" &&
        stored?.value?.status === "ready" &&
        now >= stored.time &&
        now - stored.time < 10800000
      )
        return { ...stored.value, cached: true };
      throw e;
    } finally {
      running.delete(key);
    }
  };
  const pending = get();
  running.set(key, pending);
  return pending;
}
