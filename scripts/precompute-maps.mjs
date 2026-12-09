// Run in GitHub Actions. Each worker owns one region, sharing native OM blocks
// across dates. Only small scalar grids go into the Pages release.
import { mkdir, writeFile, readFile, appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { mapCoverage } from "../lib/sky/model-runs.mjs";
import { eventDate, eventOptions } from "../lib/sky/forecast.mjs";
import { regions } from "../lib/sky/regions.mjs";
import {
  cacheFile, cacheVersion, regionFiles, packGrid, mapId, validGrid,
} from "../lib/sky/map-cache.mjs";

const root = "https://mythouyang666.github.io/rosy-cloud-forecast/";
const output = process.env.MAP_OUTPUT || "docs";
const mode = process.argv[2];
const now = Date.now();
const regionNames = Object.keys(regionFiles);
const readPlan = () => JSON.parse(process.env.MAP_PLAN);

async function published(path) {
  for (let n = 0; n < 3; n++) {
    try {
      const response = await fetch(root + path + "?check=" + now, {
        signal: AbortSignal.timeout(12000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.json();
    } catch (e) {
      console.warn("Previous release", path, e.message);
      if (n < 2) await pause(1500);
    }
  }
  return null;
}

async function save(path, data) {
  await mkdir(output + "/map-data", { recursive: true });
  await writeFile(output + "/" + path, JSON.stringify(data));
}

async function plan() {
  const hash = createHash("sha256");
  for (const file of ["engine", "weather", "map-grid", "map-cache", "regions",
    "spatial", "spatial-input", "model-runs", "ec-cloud", "ec-spatial-hourly", "forecast"])
    hash.update(await readFile("lib/sky/" + file + ".mjs"));
  hash.update(await readFile("package-lock.json"));
  const kernel = hash.digest("hex").slice(0, 16);
  const [coverage, old] = await Promise.all([mapCoverage(), published("map-data/index.json")]);
  const snapshot = {
    version: cacheVersion, kernel, ...coverage, date: eventDate("rise_1", now),
    checked: new Date(now).toISOString(),
  };
  const changed = !old?.complete || old.kernel !== kernel ||
    old.date !== snapshot.date || old.through !== snapshot.through ||
    Object.keys(coverage.runs).some((key) => coverage.runs[key] !== old.runs?.[key]) ||
    now - Date.parse(old.checked) >= 6 * 3600000;
  const result = "snapshot=" + JSON.stringify(snapshot) + "\nchanged=" + changed + "\n";
  console.log(result);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, result);
}

function targets(region, snapshot) {
  const [, south, east, north] = regions[region];
  const at = new Date(snapshot.checked);
  const events = eventOptions({
    places: [{ lat: south, lon: east }, { lat: north, lon: east }],
    through: snapshot.through,
  }, at);
  return Object.keys(events).flatMap((id) => ["GFS", "EC"].map((model) => ({
    region, date: eventDate(id, at), event: id.split("_")[0], model,
  })));
}

function fingerprint(snapshot, { date, model }) {
  // A new end time can expose previously masked cells on the final day.
  const through = Math.min(snapshot.through, Date.parse(date + "T23:59:59+08:00") / 1000);
  return [snapshot.kernel, snapshot.runs[model], snapshot.runs.CAMS, through].join("/");
}

async function generate(region) {
  const snapshot = readPlan();
  const { forecastSpatialRegion } = await import("../lib/sky/spatial-input.mjs");
  const file = cacheFile(region);
  const old = await published(file);
  const grids = {};
  const tasks = targets(region, snapshot);
  if (!tasks.length) throw new Error("No forecastable events for " + region);
  for (const task of tasks) {
    const { date, event, model } = task;
    const id = mapId(task);
    const signature = fingerprint(snapshot, task);
    const prior = old?.grids?.[id];
    if (prior?.signature === signature && validGrid(prior, region, id)) {
      grids[id] = prior;
      console.log(region, id, "reused");
      continue;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const start = Date.now();
        const grid = await forecastSpatialRegion(region, date, event, model, {
          through: snapshot.through, signal: AbortSignal.timeout(120000),
        });
        const packed = { ...packGrid(grid), signature };
        if (!validGrid(packed, region, id)) throw new Error("Grid validation failed");
        grids[id] = packed;
        console.log(region, id, grid.run, grid.aerosolRun, Date.now() - start, "ms");
        break;
      } catch (e) {
        console.warn(region, id, e.message);
        if (attempt === 0) await pause(2000);
      }
    }
    if (!grids[id]) console.warn("::warning::Browser fallback required for " + region + " " + id);
  }
  if (!Object.keys(grids).length) throw new Error("No valid maps for " + region);
  await save(file, { ...snapshot, region, grids });
}

async function validate() {
  const snapshot = readPlan();
  let count = 0, expected = 0;
  for (const region of regionNames) {
    const data = JSON.parse(await readFile(output + "/" + cacheFile(region), "utf8"));
    if (data.region !== region || data.checked !== snapshot.checked)
      throw new Error("Mismatched map batch " + region);
    const tasks = targets(region, snapshot);
    expected += tasks.length;
    for (const task of tasks) {
      const id = mapId(task), grid = data.grids[id];
      if (!grid) continue;
      if (!validGrid(grid, region, id) || grid.signature !== fingerprint(snapshot, task))
        throw new Error("Invalid published map " + region + " " + id);
      count++;
    }
  }
  console.log("Validated", count, "of", expected, "maps");
  if (!expected || count < expected * 0.9) throw new Error("Keep previous release and retry");
  await save("map-data/index.json", { ...snapshot, count, expected, complete: count === expected });
}

if (mode === "plan") await plan();
else if (mode === "validate") await validate();
else {
  const region = regionNames.find((key) => regionFiles[key] === mode);
  if (!region) throw new Error("Unknown map region");
  await generate(region);
}
