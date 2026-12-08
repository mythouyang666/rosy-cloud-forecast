import { build } from "esbuild";
import { copyFile, cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = await mkdtemp(join(root, ".pages-build-"));
const shared = {
  absWorkingDir: root, bundle: true, minify: true, format: "esm",
  platform: "browser", target: "es2022", logLevel: "warning",
};

try {
  await cp(join(root, "public"), output, { recursive: true });
  await mkdir(join(output, "spatial"), { recursive: true });
  const result = await build({
    ...shared, entryPoints: { forecast: "app/main.jsx", style: "app/globals.css" },
    entryNames: "[name]-[hash]", chunkNames: "chunk-[hash]", outdir: join(output, "assets"),
    metafile: true, splitting: true, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const assets = Object.entries(result.metafile.outputs);
  const asset = name => {
    const [path] = assets.find(([, entry]) => entry.entryPoint === name);
    return "assets/" + path.split("/").pop();
  };
  await build({
    ...shared, entryPoints: ["lib/sky/spatial-worker.mjs"],
    outfile: join(output, "spatial/forecast-worker.js"), sourcemap: "external",
    banner: { js: "/*! Open-Meteo OM reader and decoder, GPL-2.0-only. See ../licenses/openmeteo-GPL-2.txt and sources.txt. */" },
  });
  await copyFile(resolve(root, "node_modules/@openmeteo/file-format-wasm/dist/om_file_format.web.wasm"), join(output, "spatial/om_file_format.web.wasm"));
  await writeFile(join(output, "spatial/sources.txt"), [
    "Open-Meteo file-reader and file-format-wasm 0.0.21, GPL-2.0-only",
    "License: ../licenses/openmeteo-GPL-2.txt",
    "Bundled worker source: forecast-worker.js.map",
    "https://github.com/open-meteo/typescript-omfiles",
    "https://github.com/open-meteo/om-file-format",
  ].join("\n"));
  for (const section of ["home", "detailed", "map", "reanalysis"]) {
    const home = section === "home";
    const dir = home ? output : join(output, section);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.html"), `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<base href="${home ? "./" : "../"}">
<title>火烧云分析与预报 · 朝晚霞预报</title>
<meta name="description" content="查询 GFS 和 ECMWF 朝晚霞预报、鲜艳度地图和大气截面。">
<link rel="icon" href="sunset-icon.ico">
<link rel="stylesheet" href="${asset("app/globals.css")}">
<script type="module" src="${asset("app/main.jsx")}"></script>
</head><body><div id="forecast" data-section="${section}"></div>
<noscript>请启用 JavaScript 查看朝晚霞预报。</noscript></body></html>\n`);
  }
  await writeFile(join(output, ".nojekyll"), "");
  const dest = join(root, "docs");
  await rm(dest, { recursive: true, force: true });
  await rename(output, dest);
} finally {
  await rm(output, { recursive: true, force: true });
}
