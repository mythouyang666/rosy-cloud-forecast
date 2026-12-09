import { regions } from "./regions.mjs";
import {
  distances,
  solarEvent,
  sunAt,
  destination,
  evaluateProfile,
} from "./engine.mjs";

export function mapSections(region, date, event, spacing, through = Infinity) {
  const bounds = regions[region];
  if (!bounds) throw new Error("未知区域");
  const [west, south, east, north] = bounds;
  const nx = Math.ceil((east - west) / spacing) + 1,
    ny = Math.ceil((north - south) / spacing) + 1;
  const stepLon = (east - west) / (nx - 1),
    stepLat = (north - south) / (ny - 1),
    sections = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const place = {
        lat: south + j * stepLat,
        lon: west + i * stepLon,
        name: region,
      };
      const time = solarEvent(place, date, event);
      if (time === null || time > through) {
        sections.push({ place, time: null, points: [] });
        continue;
      }
      const az = sunAt(time, place.lat, place.lon).az;
      sections.push({
        place,
        time,
        points: distances.map((km) => destination(place, az, km)),
      });
    }
  return { bounds, nx, ny, stepLon, stepLat, sections };
}

export async function scoreRegion(
  mesh,
  date,
  event,
  model,
  read,
  options = {},
) {
  const { bounds, nx, ny, stepLon, stepLat, sections } = mesh;
  const cells = [];
  let lastYield = Date.now();
  for (const section of sections) {
    options.signal?.throwIfAborted();
    const { place, time, points } = section;
    const columns = points.map((p) => read(p, time));
    if (time === null || columns.includes(null))
      cells.push({ ...place, score: null, verdict: "缺资料" });
    else {
      const { score, verdict } = evaluateProfile({
        place,
        date,
        time,
        event,
        model,
        air: { columns },
      });
      cells.push({ ...place, score, verdict });
    }
    if (Date.now() - lastYield > 60) {
      options.onProgress?.("计算日照与云层遮挡", cells.length, sections.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
      lastYield = Date.now();
    }
  }
  if (!cells.some((c) => c.score !== null))
    throw new Error("这个区域缺少有效的云层或气溶胶资料。");
  return { bounds, nx, ny, stepLat, stepLon, cells, date, event, model };
}
