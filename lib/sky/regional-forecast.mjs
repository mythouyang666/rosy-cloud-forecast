import { regions } from "./regions.mjs";
import {
  distances,
  solarEvent,
  sunAt,
  destination,
  evaluateProfile,
} from "./engine.mjs";
import { fetchRegionalAtmospheres, maxRequestPoints } from "./weather.mjs";
const cached = new Map();
async function compute(region, date, event, model) {
  const [west, south, east, north] = regions[region],
    sections = [];
  const stepLon = (east - west) / 3,
    stepLat = (north - south) / 3;
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) {
      const lat = south + (j + 0.5) * stepLat,
        lon = west + (i + 0.5) * stepLon;
      const place = { name: region, lat, lon },
        time = solarEvent(place, date, event);
      if (time === null) continue;
      const az = sunAt(time, lat, lon).az;
      sections.push({
        place,
        time,
        points: distances.map((d) => destination(place, az, d)),
      });
    }
  const sectionsPerRequest = Math.floor(maxRequestPoints / distances.length);
  const atmospheres = [];
  for (let i = 0; i < sections.length; i += sectionsPerRequest) {
    const batch = sections.slice(i, i + sectionsPerRequest);
    atmospheres.push(...await fetchRegionalAtmospheres(batch, model));
  }
  const cells = sections.map(({ place, time }, i) => {
    const air = atmospheres[i];
    if (!air) return { ...place, score: null, verdict: "缺资料" };
    const { score, verdict } = evaluateProfile({
      place,
      time,
      air,
      model,
      date,
      event,
    });
    return { ...place, score, verdict };
  });
  return { date, model, event, stepLat, stepLon, cells };
}
export function forecastRegion(region, date, event, model) {
  if (!Object.hasOwn(regions, region)) throw new Error("未知区域");
  const key = [region, date, event, model].join("/"),
    now = Date.now(),
    prev = cached.get(key);
  if (prev && now - prev.time < 900_000) return prev.promise;
  if (cached.size >= 24) cached.delete(cached.keys().next().value);
  const entry = { time: now, promise: compute(region, date, event, model) };
  cached.set(key, entry);
  entry.promise.catch(() => {
    if (cached.get(key) === entry) cached.delete(key);
  });
  return entry.promise;
}
