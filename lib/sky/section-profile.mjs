import {
  destination,
  solarEvent,
  sunAt,
  evaluateProfile,
  distances,
} from "./engine.mjs";
import { loadProfileField } from "./spatial-input.mjs";

export async function forecastSection(
  { lat, lon, model, date, event, run },
  options = {},
) {
  const place = { lat, lon },
    time = solarEvent(place, date, event);
  if (time === null) throw new Error("当天没有该太阳事件。");
  const az = sunAt(time, lat, lon).az;
  const samples = [];
  for (let km = -100; km <= 900; km += 25) {
    samples.push({
      km,
      ...destination(place, km < 0 ? az + 180 : az, Math.abs(km)),
    });
  }
  const { read, ...meta } = await loadProfileField({
    points: samples,
    model,
    first: time,
    last: time,
    preferredRun: run,
    options,
    section: true,
  });
  const columns = samples.map(({ km, lat, lon }) => {
    const col = read({ lat, lon }, time);
    return col ? { km, lat, lon, ...col } : { km, lat, lon, levels: [] };
  });
  if (!columns.some((c) => c.levels.length))
    throw new Error("所选时次缺少气压层资料。");
  const lightPath = distances.map((km) =>
    read(destination(place, az, km), time),
  );
  const local = lightPath.every(Boolean)
    ? evaluateProfile({
        place,
        date,
        event,
        model,
        time,
        air: { columns: lightPath },
      })
    : null;
  return {
    columns,
    az,
    time,
    model,
    lat,
    lon,
    ...meta,
    series: local?.samples ?? [],
    score: local?.score ?? null,
  };
}
