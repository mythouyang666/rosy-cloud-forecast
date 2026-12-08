# 朝晚霞预报

选择城市、日出或日落时段，以及 GFS 或 ECMWF 模式，查看火烧云鲜艳度、气溶胶等级、区域地图和大气截面。[打开预报网站](https://mythouyang666.github.io/rosy-cloud-forecast/)

浏览器从 Open-Meteo 的天气、空气质量接口及公开 OM 格点存档读取资料，结合太阳方向、云层和气溶胶独立估算朝晚霞。城市查询优先使用随站点发布的地名库。实时预报依赖上游气象数据可用性，等级说明、数据来源和历史验证见网页。

## 本地构建与发布

使用 Node.js 22.13 或更新版本，在仓库目录运行：

```sh
npm ci
npm test
npm run build
python3 -m http.server 8080 --directory docs
```

在浏览器中打开 `http://localhost:8080/`。GitHub Pages 从 `main` 分支的 `docs/` 目录发布。更新预报代码后重新构建，将源码与生成的 `docs/` 一同提交即可更新网站。
