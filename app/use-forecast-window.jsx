import { useEffect, useMemo, useState } from "react";
import { eventDate, eventLabel, eventOptions } from "../lib/sky/forecast.mjs";
import { pointCoverage } from "../lib/sky/weather.mjs";
import { mapCoverage } from "../lib/sky/model-runs.mjs";
import { loadBundle } from "../lib/sky/map-cache.mjs";
import { regions } from "../lib/sky/regions.mjs";

const interval = 300000;
async function loadWindow(city, region, onPlace) {
  if (region) {
    try {
      return await loadBundle(region);
    } catch {
      return mapCoverage();
    }
  }
  const { resolvePlace } = await import("../lib/sky/places.mjs");
  const place = await resolvePlace(city);
  onPlace(place);
  return pointCoverage(place);
}

function choices(data, region, now) {
  if (!data) {
    const initial = ["rise_1", "set_1", "rise_2", "set_2"];
    return Object.fromEntries(initial.map((id) => [id, eventLabel(id, now)]));
  }
  if (!region) return eventOptions(data, now);
  // Partial last day: sunrise or sunset reaches the eastern edge first.
  const [, south, east, north] = regions[region];
  const places = [{ lat: south, lon: east }, { lat: north, lon: east }];
  return eventOptions({ ...data, places }, now);
}

export function useForecastWindow({ city, region, event }) {
  const [result, setResult] = useState(null);
  const [location, setLocation] = useState(null);
  const [now, setNow] = useState(Date.now);
  const today = eventDate("rise_1", now);
  useEffect(() => {
    let closed = false;
    let last = 0;
    async function check() {
      const time = Date.now();
      if (time - last < interval && eventDate("rise_1", time) === today) return;
      last = time;
      setNow(time);
      try {
        const data = await loadWindow(city, region, (place) => {
          if (!closed) setLocation({ city, place });
        });
        if (!closed) setResult({ city, region, data });
      } catch {
        // Preserve direct access if only the bulk availability query fails.
        if (!closed) setResult({ city, region, failed: true });
      }
    }
    check();
    const timer = setInterval(check, interval);
    const tomorrow = Date.parse(today + "T00:00:00+08:00") + 86400000;
    const midnight = setTimeout(() => setNow(Date.now()), tomorrow - Date.now() + 20);
    document.addEventListener("visibilitychange", check);
    return () => {
      closed = true;
      clearTimeout(midnight);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [city, region, today]);

  const active = result?.city === city && result?.region === region ? result : null;
  const data = active?.data;
  const options = useMemo(() => choices(data, region, now), [data, region, now]);
  const last = Object.values(options).at(-1);
  const available = Object.hasOwn(options, event);
  let message = "正在核对预报时段…";
  if (active?.failed) message = "暂时无法核实时效，可稍后重试。";
  if (data) {
    const label = region ? "地图" : "预报";
    message = last
      ? label + "可查至 " + last + "。远期云况变化较大，建议临近时复查。"
      : "暂无三种资料共同覆盖的时段。";
  }
  return {
    place: !region && location?.city === city ? location?.place : null,
    date: eventDate(event, now),
    options, message, through: data?.through,
    unavailable: !!data && !available,
    // Give the same-origin cache the first chance before starting a heavy worker.
    canRequest: (available && (!region || !!active)) || active?.failed,
    bundle: data?.grids ? data : null,
    checkedAt: Math.floor(now / interval),
  };
}
