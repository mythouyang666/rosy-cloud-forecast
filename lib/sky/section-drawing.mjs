export const humidityBands = [
  [0, "#e6d2c7"],
  [10, "#ecddd6"],
  [20, "#f2eae7"],
  [30, "#f9f5f2"],
  [40, "#ffffff"],
  [50, "#e6f0e7"],
  [60, "#d3e6d3"],
  [70, "#c3dcc9"],
  [80, "#97beab"],
  [90, "#9fd6dd"],
  [95, "#8bc1dd"],
  [99, "#6da3d2"],
];
const colors = humidityBands.map(([, hex]) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
);

export function layerValue(col, z) {
  const levels = col?.sectionLevels;
  if (
    !levels?.length ||
    z < col.elevation ||
    z < levels[0].z ||
    z > levels.at(-1).z
  )
    return null;
  let i = 0;
  while (i + 1 < levels.length && levels[i + 1].z < z) i++;
  const a = levels[i],
    b = levels[i + 1] || a,
    u = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
  return {
    rh: 100 * (a.rh + (b.rh - a.rh) * u),
    temp: a.temp + (b.temp - a.temp) * u,
  };
}

// Marching squares on the interpolated temperature field. Join intersections
// at each contour level and use the cell centre to resolve saddle cases.
function drawIsotherms(ctx, field, w, h, left, top) {
  const step = 5;
  const paths = new Map(),
    labels = new Map();
  for (let y = 0; y < h - 1; y += step)
    for (let x = 0; x < w - 1; x += step) {
      const ex = Math.min(x + step, w - 1),
        ey = Math.min(y + step, h - 1);
      const t = [
        field[y * w + x],
        field[y * w + ex],
        field[ey * w + ex],
        field[ey * w + x],
      ];
      if (t.some((v) => !Number.isFinite(v))) continue;
      const coords = [
        [x, y],
        [ex, y],
        [ex, ey],
        [x, ey],
      ];
      for (
        let v = Math.ceil(Math.min(...t) / 5) * 5;
        v <= Math.max(...t);
        v += 5
      ) {
        const p = [];
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          if (t[k] < v === t[n] < v) continue;
          const a = (v - t[k]) / (t[n] - t[k]);
          p.push([
            left + coords[k][0] + (coords[n][0] - coords[k][0]) * a,
            top + coords[k][1] + (coords[n][1] - coords[k][1]) * a,
          ]);
        }
        if (
          p.length === 4 &&
          t[0] >= v !== t.reduce((a, b) => a + b, 0) / 4 >= v
        )
          p.push(p.shift());
        let path = paths.get(v);
        if (!path) {
          path = new Path2D();
          paths.set(v, path);
        }
        for (let k = 0; k + 1 < p.length; k += 2) {
          path.moveTo(...p[k]);
          path.lineTo(...p[k + 1]);
        }
        const anchor = 0.47 + 0.39 * Math.sin(v * 1.9),
          target = anchor * w;
        if (
          p.length &&
          y > 10 &&
          y < h - 12 &&
          (!labels.has(v) || Math.abs(x - target) < labels.get(v).err)
        )
          labels.set(v, { err: Math.abs(x - target), x: p[0][0], y: p[0][1] });
      }
    }
  for (const [v, path] of paths) {
    const heavy = v === 0 || v === -20;
    ctx.strokeStyle = heavy ? "#26303a" : "#626a70";
    ctx.lineWidth = heavy ? 1.65 : 0.68;
    ctx.setLineDash(v < 0 ? (heavy ? [5, 2] : [3, 2]) : []);
    ctx.stroke(path);
  }
  ctx.setLineDash([]);
  ctx.font = (w < 460 ? "9" : "11") + "px system-ui";
  ctx.textAlign = "center";
  for (const [v, p] of labels) {
    if (v % 10 !== 0 || p.err > 65) continue;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fffc";
    ctx.strokeText(v + "°", p.x, p.y + 3);
    ctx.fillStyle = "#333c43";
    ctx.fillText(v + "°", p.x, p.y + 3);
  }
}

export function paintSection(canvas, width, section) {
  const small = width < 550,
    left = small ? 34 : 51,
    top = 20,
    w = Math.max(50, Math.floor(width - left - 9));
  const h = Math.round(Math.max(small ? 226 : 295, Math.min(500, w * 0.6))),
    height = top + h + 48;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.height = height + "px";
  const c = canvas.getContext("2d");
  c.scale(ratio, ratio);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, width, height);
  const cols = section.columns,
    lo = cols[0].km,
    hi = cols.at(-1).km;
  const x = (km) => left + ((km - lo) * w) / (hi - lo),
    y = (z) => top + h - (z * h) / 18000;
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = h;
  const rc = layer.getContext("2d"),
    img = rc.createImageData(w, h),
    temp = new Float32Array(w * h).fill(NaN);
  for (let j = 0; j < h; j++) {
    const z = ((h - j - 0.5) / h) * 18000;
    const row = cols.map((col) => layerValue(col, z));
    for (let i = 0; i < w; i++) {
      const f = ((i + 0.5) / w) * (cols.length - 1),
        k = Math.floor(f),
        u = f - k;
      const a = row[k],
        b = row[k + 1];
      const idx = j * w + i;
      let color;
      if (a && b) {
        const rh = a.rh + (b.rh - a.rh) * u;
        let band = humidityBands.length - 1;
        while (band > 0 && rh < humidityBands[band][0]) band--;
        color = colors[band];
        temp[idx] = a.temp + (b.temp - a.temp) * u;
      } else color = (i + j) % 9 < 2 ? [206, 209, 212] : [246, 247, 248];
      const offset = idx * 4;
      img.data[offset] = color[0];
      img.data[offset + 1] = color[1];
      img.data[offset + 2] = color[2];
      img.data[offset + 3] = 255;
    }
  }
  rc.putImageData(img, 0, 0);
  c.drawImage(layer, left, top);
  c.save();
  c.beginPath();
  c.rect(left, top, w, h);
  c.clip();
  drawIsotherms(c, temp, w, h, left, top);
  const local = cols.find((col) => col.km === 0);
  c.font = (small ? "9" : "10.5") + "px system-ui";
  c.fillStyle = "#786f6c";
  if (Number.isFinite(local?.elevation)) {
    for (const angle of small ? [90, 5, 1, 0] : [90, 10, 5, 3, 2, 1, 0.5, 0]) {
      c.beginPath();
      c.moveTo(x(0), y(local.elevation));
      let labelX = x(0);
      if (angle === 90) c.lineTo(x(0), top);
      else
        for (let d = 0; d <= hi; d += 2) {
          const z =
            local.elevation +
            1000 *
              (d * Math.tan((angle * Math.PI) / 180) + (d * d) / (2 * 6371));
          c.lineTo(x(d), y(z));
          if (z < 18000) labelX = x(d);
        }
      c.lineWidth = 0.65;
      c.strokeStyle = "rgba(123,99,93,.54)";
      c.stroke();
      c.textAlign = "left";
      c.fillText(angle + "°", labelX + 2, top + 12);
    }
  }
  for (const tau of [0.01, 0.02, 0.05, 0.1]) {
    c.beginPath();
    let started = false;
    for (const col of cols) {
      if (!(col.aod >= tau) || !Number.isFinite(col.elevation)) {
        started = false;
        continue;
      }
      const z = col.elevation + 1500 * Math.log(col.aod / tau);
      if (started) c.lineTo(x(col.km), y(z));
      else c.moveTo(x(col.km), y(z));
      started = true;
    }
    c.strokeStyle = "#d34c4c";
    c.lineWidth = 0.8;
    c.stroke();
    const col =
      cols[
        Math.round((Math.log10(tau) + 2) * 5) + Math.floor(cols.length * 0.32)
      ];
    if (col?.aod >= tau) {
      c.fillStyle = "#a52b2c";
      c.textAlign = "left";
      c.fillText(
        tau.toFixed(2),
        x(col.km) + 1,
        y(col.elevation + 1500 * Math.log(col.aod / tau)) - 2,
      );
    }
  }
  if (local?.sectionLevels?.length) {
    c.beginPath();
    for (let j = 0; j < h; j++) {
      if (layerValue(local, ((h - j - 0.5) / h) * 18000)?.rh >= 90) {
        c.moveTo(x(0), top + j);
        c.lineTo(x(0), top + j + 1);
      }
    }
    c.strokeStyle = "#17658c";
    c.lineWidth = 3;
    c.stroke();
  }
  c.fillStyle = "#76797c";
  for (let k = 1; k < cols.length; k++) {
    const a = cols[k - 1],
      b = cols[k];
    if (!Number.isFinite(a.elevation) || !Number.isFinite(b.elevation))
      continue;
    c.beginPath();
    c.moveTo(x(a.km), y(0));
    c.lineTo(x(a.km), y(a.elevation));
    c.lineTo(x(b.km), y(b.elevation));
    c.lineTo(x(b.km), y(0));
    c.closePath();
    c.fill();
  }
  c.restore();
  c.strokeStyle = "#2e353a";
  c.lineWidth = 1;
  c.strokeRect(left, top, w, h);
  c.fillStyle = "#414950";
  c.textAlign = "right";
  c.font = (small ? "10" : "12") + "px system-ui";
  for (let km = 0; km <= 18; km += 2)
    c.fillText(String(km), left - 6, y(km * 1000) + 3);
  c.textAlign = "left";
  c.fillText("海拔（km）", 2, top - 6);
  c.textAlign = "center";
  for (let km = lo; km <= hi; km += 100) {
    if (small && km > 0 && km % 200 !== 0 && km !== hi) continue;
    const xx = x(km);
    c.fillText(String(km), Math.min(xx, width - 11), top + h + 15);
  }
  c.fillStyle = "#b73934";
  c.beginPath();
  c.moveTo(x(0), y(0));
  c.lineTo(x(0) - 4, y(0) + 5);
  c.lineTo(x(0) + 4, y(0) + 5);
  c.fill();
  c.fillStyle = "#32404d";
  c.font = (small ? "11" : "13") + "px system-ui";
  c.fillText("沿太阳方位的距离（km）", left + w / 2, top + h + 37);
}
