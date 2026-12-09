export const s3 = "https://openmeteo.s3.amazonaws.com";
const domains = ["ncep_gfs025", "ncep_gfs013", "ecmwf_ifs025", "cams_global"];

export function iso(value) {
  return new Date(value).toISOString();
}

export function cyclePath(stamp) {
  const time = iso(stamp);
  return (
    time.slice(0, 10).replaceAll("-", "/") +
    "/" +
    time.slice(11, 13) +
    time.slice(14, 16) +
    "Z"
  );
}

export async function latestSpatialRun(domain, run, signal) {
  if (!domains.includes(domain)) throw new Error("不支持的空间资料模式");
  const suffix = run ? cyclePath(run) + "/meta.json" : "latest.json";
  const response = await fetch(s3 + "/data_spatial/" + domain + "/" + suffix, {
    signal,
  });
  if (!response.ok) throw new Error("模式起报清单缺失 HTTP " + response.status);
  const meta = await response.json();
  if (
    !meta.valid_times?.length ||
    !meta.variables?.length ||
    !Number.isFinite(Date.parse(meta.reference_time)) ||
    (run && Date.parse(meta.reference_time) !== Date.parse(run))
  )
    throw new Error("模式起报清单无效");
  return meta;
}

// GFS bands and pressure levels must come from the same initialization.
// EC's short intermediate run can end before the preceding main run.
export async function mapCoverage() {
  const signal = AbortSignal.timeout(12000);
  const latest = await Promise.all(domains.map((d) => latestSpatialRun(d, undefined, signal)));
  const [pressure, bands, ec, cams] = latest;
  const gfsRun = [pressure, bands].map((m) => m.reference_time).sort()[0];
  const end = (m) => Math.max(...m.valid_times.map(Date.parse)) / 1000;
  const gfs = await Promise.all([pressure, bands].map((m, i) =>
    m.reference_time === gfsRun ? m : latestSpatialRun(domains[i], gfsRun, signal)));
  let ecEnd = end(ec);
  if (ecEnd < end(cams)) {
    const previous = iso(Date.parse(ec.reference_time) - 6 * 3600000);
    const older = await latestSpatialRun("ecmwf_ifs025", previous, signal).catch(() => null);
    if (older) ecEnd = Math.max(ecEnd, end(older));
  }
  const through = Math.min(...gfs.map(end), ecEnd, end(cams));
  if (!Number.isFinite(through)) throw new Error("模式预报时效无效");
  return {
    through,
    runs: { GFS: gfsRun, EC: ec.reference_time, CAMS: cams.reference_time },
  };
}

// Native GFS switches from hourly fields to three-hour fields after lead 120.
export function hasTimeGap(domain, run, times) {
  return times.some((time, i) => {
    if (!i) return false;
    const prev = times[i - 1];
    const threeHourly = domain === "ecmwf_ifs025" ||
      (domain.startsWith("ncep_gfs") && prev - run >= 120 * 3600);
    return time - prev > (threeHourly ? 3 : 1) * 3600;
  });
}
