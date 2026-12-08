// Plate carrée, with the same WGS84 bounds for geography, grid and cursor.
export const bands = [
  [0, "#ffffff"],
  [0.25, "#d8d2ef"],
  [0.5, "#cba6d9"],
  [0.75, "#e196c4"],
  [1, "#f28eba"],
  [1.25, "#f47fae"],
  [1.5, "#f8789e"],
  [1.75, "#ff817d"],
  [2, "#73ec70"],
  [2.25, "#36ed44"],
  [2.5, "#14db29"],
];
export function scoreBand(value) {
  if (!Number.isFinite(value) || value < 0) return -1;
  let band = bands.length - 1;
  while (band > 0 && value < bands[band][0]) band--;
  return band;
}
export const barTicks = [0, 0.25, 0.5, 1, 1.5, 2, 2.5];
const bandColors = bands.map(([, color]) =>
  [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)),
);

export function gridValue(grid, lon, lat) {
  if (!grid) return null;
  const [w, s, e, n] = grid.bounds;
  if (lon < w || lon > e || lat < s || lat > n) return null;
  const x = Math.min(grid.nx - 1, (lon - w) / grid.stepLon);
  const y = Math.min(grid.ny - 1, (lat - s) / grid.stepLat);
  const i = Math.min(grid.nx - 2, Math.floor(x)),
    j = Math.min(grid.ny - 2, Math.floor(y));
  const k = j * grid.nx + i,
    u = x - i,
    v = y - j;
  let value = 0;
  const scores = grid.cells;
  for (const [index, weight] of [
    [k, (1 - u) * (1 - v)],
    [k + 1, u * (1 - v)],
    [k + grid.nx, (1 - u) * v],
    [k + grid.nx + 1, u * v],
  ]) {
    if (weight < 1e-10) continue;
    if (!Number.isFinite(scores[index]?.score)) return null;
    value += scores[index].score * weight;
  }
  return value;
}

export function plotLayout(width, bounds) {
  const [w, s, e, n] = bounds,
    left = width < 490 ? 31 : 46;
  const top = 8,
    pw = width - left - (width < 490 ? 8 : 16);
  const ph = Math.round((pw * (n - s)) / (e - w));
  const x = (lon) => left + ((lon - w) * pw) / (e - w),
    y = (lat) => top + ((n - lat) * ph) / (n - s);
  return {
    left,
    top,
    pw,
    ph,
    x,
    y,
    height: top + ph + 31,
    lon: (px) => w + ((px - left) * (e - w)) / pw,
    lat: (py) => n - ((py - top) * (n - s)) / ph,
  };
}

function drawForecast(c, grid, layout) {
  const { left, top, pw, ph } = layout;
  const layer = document.createElement("canvas");
  const w = Math.ceil(pw),
    h = Math.ceil(ph);
  layer.width = w;
  layer.height = h;
  const overlay = layer.getContext("2d"),
    img = overlay.createImageData(w, h);
  const previous = new Int8Array(w).fill(-2);

  for (let j = 0; j < h; j++) {
    let last = -2;
    const lat = layout.lat(top + ((j + 0.5) * ph) / h);
    for (let i = 0; i < w; i++) {
      const lon = layout.lon(left + ((i + 0.5) * pw) / w),
        val = gridValue(grid, lon, lat);
      const index = (j * w + i) * 4;
      const b = scoreBand(val);
      const edge =
        (previous[i] >= 0 && previous[i] !== b) || (last >= 0 && last !== b);
      let rgb = null,
        alpha = 0;
      if (b < 0 && (i + j) % 9 < 2) {
        rgb = [102, 109, 121];
        alpha = 95;
      } else if (b >= 0 && edge) {
        rgb = [94, 62, 112];
        alpha = 158;
      } else if (b > 0) {
        rgb = bandColors[b];
        alpha = 168;
      }
      if (rgb) {
        img.data[index] = rgb[0];
        img.data[index + 1] = rgb[1];
        img.data[index + 2] = rgb[2];
        img.data[index + 3] = alpha;
      }
      previous[i] = b;
      last = b;
    }
  }
  overlay.putImageData(img, 0, 0);
  c.drawImage(layer, left, top, pw, ph);
}

function paths(c, lines, l, closed = false) {
  c.beginPath();
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const [lon, lat] = line[i];
      if (i === 0) c.moveTo(l.x(lon), l.y(lat));
      else c.lineTo(l.x(lon), l.y(lat));
    }
    if (closed) c.closePath();
  }
}
function axisTicks(min, max, pixels) {
  const step =
    [0.5, 1, 2, 5, 10].find((d) => (pixels * d) / (max - min) >= 43) || 10;
  const values = [];
  for (
    let v = Math.ceil((min - 1e-9) / step) * step;
    v <= max + 1e-9;
    v += step
  )
    values.push(v);
  return values;
}
function labelCities(c, cities, l, bounds) {
  const [west, south, east, north] = bounds,
    occupied = [];
  const small = l.pw < 500;
  for (const city of cities) {
    if (
      city.lon <= west ||
      city.lon >= east ||
      city.lat <= south ||
      city.lat >= north
    )
      continue;
    const x = l.x(city.lon),
      y = l.y(city.lat),
      major = city.rank <= 2;
    const size = major ? (small ? 12 : 16) : small ? 10 : 11.5;
    const name = city.name.replace(/市$/, "");
    c.font = (major ? "600 " : "") + size + "px system-ui, sans-serif";
    const tw = c.measureText(name).width,
      gap = major ? 3.5 : 2;
    const positions = [
      [x - tw / 2, y - gap - size],
      [x + gap, y - size / 2],
      [x - tw - gap, y - size / 2],
      [x - tw / 2, y + gap],
    ];
    let box;
    for (const [xx, yy] of positions) {
      if (
        xx < l.left + 1 ||
        yy < l.top + 1 ||
        xx + tw > l.left + l.pw - 1 ||
        yy + size > l.top + l.ph - 1
      )
        continue;
      const rect = [
        Math.min(xx, x) - 2,
        Math.min(yy, y) - 2,
        Math.max(xx + tw, x) + 2,
        Math.max(yy + size, y) + 2,
      ];
      if (
        occupied.every(
          (r) =>
            r[2] < rect[0] ||
            r[0] > rect[2] ||
            r[3] < rect[1] ||
            r[1] > rect[3],
        )
      ) {
        box = [xx, yy, rect];
        break;
      }
    }
    if (!box) continue;
    occupied.push(box[2]);
    c.fillStyle = major ? "#dd4439" : "#d68a62";
    c.beginPath();
    c.arc(x, y, major ? 2.35 : 1.35, 0, Math.PI * 2);
    c.fill();
    c.lineJoin = "round";
    c.lineWidth = major ? 2.8 : 2;
    c.strokeStyle = "rgba(255,255,255,.9)";
    c.fillStyle = major ? "#202328" : "#726860";
    c.strokeText(name, box[0], box[1] + size * 0.87);
    c.fillText(name, box[0], box[1] + size * 0.87);
  }
}

export function paintForecastMap(
  canvas,
  width,
  bounds,
  geography,
  grid,
  cities,
) {
  const l = plotLayout(width, bounds),
    dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = canvas.getContext("2d");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(l.height * dpr);
  canvas.style.height = l.height + "px";
  c.scale(dpr, dpr);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, width, l.height);
  const [west, south, east, north] = bounds;
  const lonTicks = axisTicks(west, east, l.pw),
    latTicks = axisTicks(south, north, l.ph);
  c.save();
  c.beginPath();
  c.rect(l.left, l.top, l.pw, l.ph);
  c.clip();
  c.fillStyle = "#a6c2e5";
  c.fillRect(l.left, l.top, l.pw, l.ph);
  paths(c, geography.land.flat(), l, true);
  c.fillStyle = "#fffefa";
  c.fill("evenodd");
  paths(c, geography.lakes.flat(), l, true);
  c.fillStyle = "#aac9e8";
  c.fill("evenodd");
  paths(c, geography.rivers, l);
  c.strokeStyle = "#a5bfda";
  c.lineWidth = 0.85;
  c.stroke();
  if (grid) drawForecast(c, grid, l);
  paths(c, geography.land.flat(), l, true);
  c.strokeStyle = "#7d8490";
  c.lineWidth = 0.95;
  c.stroke();
  paths(c, geography.admin1, l);
  c.strokeStyle = "#71747b";
  c.lineWidth = 1.15;
  c.stroke();
  paths(c, geography.admin0, l);
  c.strokeStyle = "#4b5058";
  c.lineWidth = 1.5;
  c.stroke();
  c.beginPath();
  for (const lon of lonTicks) {
    c.moveTo(l.x(lon), l.top);
    c.lineTo(l.x(lon), l.top + l.ph);
  }
  for (const lat of latTicks) {
    c.moveTo(l.left, l.y(lat));
    c.lineTo(l.left + l.pw, l.y(lat));
  }
  c.strokeStyle = "rgba(64,80,92,.42)";
  c.lineWidth = 0.65;
  c.setLineDash([2, 2]);
  c.stroke();
  c.setLineDash([]);
  labelCities(c, cities, l, bounds);
  c.restore();
  c.strokeStyle = "#38414a";
  c.lineWidth = 1;
  c.strokeRect(l.left, l.top, l.pw, l.ph);
  c.font = (width < 490 ? 10.5 : 12) + "px system-ui, sans-serif";
  c.fillStyle = "#38414a";
  c.textAlign = "center";
  for (const lon of lonTicks)
    c.fillText(lon + "°", l.x(lon), l.top + l.ph + 17);
  c.textAlign = "right";
  for (const lat of latTicks) c.fillText(lat + "°", l.left - 5, l.y(lat) + 4);
  return l;
}
