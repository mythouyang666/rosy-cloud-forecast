import gazetteer from "./gazetteer.mjs";

// The administrative point inventory derives from GeoNames under CC BY 4.0.
// Viewpoint coordinates are distinct from the county's representative point.
const viewpoints = [
  [
    "云南省 · 德钦县 · 飞来寺观景台",
    28.4412,
    98.87618,
    ["飞来寺", "飛來寺", "飞来寺观景台", "Feilai"],
    4,
  ], // © OpenStreetMap contributors, node 3154070663.
  [
    "云南省 · 德钦县 · 雾浓顶观景台",
    28.44998,
    98.91092,
    ["雾浓顶", "霧濃頂", "十三白塔迎宾台", "雾浓顶观景台", "Wunongding"],
    4,
  ], // Deqin viewpoint in the local Meili photographic gazetteer.
];
const compact = (value) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·/－-]/g, "");
const short = (value) =>
  value.replace(
    /特别行政区$|维吾尔自治区$|壮族自治区$|回族自治区$|自治区$|地区$|[市县区省]$/u,
    "",
  );
const regionAliases = {
  迪庆藏族自治州: "迪庆",
  大理白族自治州: "大理",
  甘孜藏族自治州: "甘孜",
  阿坝藏族羌族自治州: "阿坝",
  西双版纳傣族自治州: "西双版纳",
  延边朝鲜族自治州: "延边",
};
const toPlace = (r) => ({ name: r.name, lat: r.lat, lon: r.lon });
const places = [
  ...viewpoints,
  ...gazetteer
    .trimEnd()
    .split("\n")
    .map((line) => {
      const [label, lat, lon, aliases, rank] = line.split("\t");
      return [
        label,
        Number(lat),
        Number(lon),
        aliases.split("|").filter(Boolean),
        Number(rank),
      ];
    }),
].map(([name, lat, lon, aliases, rank]) => {
  const parts = name.split(" · ");
  const terminal = parts.at(-1);
  const leaf = compact(terminal);
  const keys = new Set();
  for (let start = 0; start < parts.length; start++) {
    const suffix = parts.slice(start);
    keys.add(compact(suffix.join("")));
    keys.add(compact(suffix.map(short).join("")));
  }
  if (parts.length > 1) {
    keys.add(compact(short(parts[0]) + short(terminal)));
    const parent = parts.at(-2);
    for (const name of [short(parent), regionAliases[parent]].filter(Boolean)) {
      keys.add(compact(name + terminal));
      keys.add(compact(name + short(terminal)));
    }
  }
  return {
    name,
    lat,
    lon,
    rank,
    leaf,
    leafShort: compact(short(terminal)),
    full: compact(name),
    keys,
    aliases: aliases.map(compact),
  };
});

const coords =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*[,，]\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/u;
function coordinatePlace(text) {
  const picked = text.match(/^(.+?)〔([^〕]+)〕$/u);
  const match = coords.exec(picked ? picked[2] : text);
  if (!match) return null;
  const lat = Number(match[1]),
    lon = Number(match[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw new Error(
      "坐标请按纬度、经度输入，纬度范围为 −90 至 90，经度范围为 −180 至 180。",
    );
  return { name: picked ? text : [lat, lon].join(", "), lat, lon };
}

function rate(row, key) {
  if (row.full === key) return 1;
  if (row.leaf === key || row.leafShort === key) return 2;
  if (row.keys.has(key)) return 3;
  if (row.aliases.includes(key)) return 4;
  if (row.leaf.startsWith(key)) return 5;
  if (row.full.startsWith(key) || row.aliases.some((a) => a.startsWith(key)))
    return 6;
  if (row.full.includes(key) || row.aliases.some((a) => a.includes(key)))
    return 7;
  return 0;
}

function localMatches(key) {
  const matches = [];
  for (const row of places) {
    const priority = rate(row, key);
    if (priority) matches.push({ row, priority });
  }
  return matches.sort(
    (a, b) =>
      a.priority - b.priority ||
      b.row.rank - a.row.rank ||
      a.row.name.localeCompare(b.row.name, "zh-CN"),
  );
}

async function remoteMatches(input) {
  if (input.length < 2) return [];
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({
    name: input,
    count: "20",
    language: "zh",
    format: "json",
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok)
    throw new Error("补充地名服务暂时不可用，可以直接输入纬度、经度。");
  const data = await response.json();
  // The forecasting tool uses Beijing calendar dates for its main coverage area.
  return (data.results || [])
    .filter(
      (p) =>
        ["CN", "HK", "MO", "TW"].includes(p.country_code) &&
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude),
    )
    .map((p) => {
      const label = [
        ...new Set([p.admin1, p.admin2, p.name].filter(Boolean)),
      ].join(" · ");
      // Include coordinates so this selected location round-trips on another server.
      const place = {
        name: label + "〔" + p.latitude + "," + p.longitude + "〕",
        lat: p.latitude,
        lon: p.longitude,
      };
      return { place, exact: compact(short(p.name)) === compact(short(input)) };
    });
}

export async function searchPlaces(query) {
  const input = String(query ?? "").trim();
  if (!input || input.length > 64) return [];
  const point = coordinatePlace(input);
  if (point) return [point];
  const key = compact(input);
  if (!key) return [];
  const matches = localMatches(key);
  if (matches.length) return matches.slice(0, 24).map((m) => toPlace(m.row));
  return (await remoteMatches(input)).map((m) => m.place);
}

export async function resolvePlace(query) {
  const input = String(query ?? "").trim();
  if (!input || input.length > 64)
    throw new Error("请输入地点名称或纬度、经度。");
  const point = coordinatePlace(input);
  if (point) return point;
  const matches = localMatches(compact(input));
  if (matches.length) {
    const top = matches[0].priority;
    const exact = matches.filter((m) => m.priority === top);
    if (top <= 4 && exact.length === 1) return toPlace(exact[0].row);
    throw new Error("请从候选列表选择具体地点，或输入纬度、经度。");
  }
  let remote;
  try {
    remote = await remoteMatches(input);
  } catch {
    throw new Error(
      "本地名录没有该地点，补充地名服务暂时不可用。请直接输入纬度、经度。",
    );
  }
  const exact = remote.filter((m) => m.exact);
  if (remote.length === 1 && exact.length === 1) return exact[0].place;
  if (remote.length)
    throw new Error("请从候选列表选择具体地点，或输入纬度、经度。");
  throw new Error("没有找到该地点，请输入区县名称或纬度、经度。");
}
