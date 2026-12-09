import { forecastSpatialRegion } from "./spatial-input.mjs";
import { forecastSection } from "./section-profile.mjs";

self.onmessage = async ({ data: { kind, params } }) => {
  let lastStatus = "";
  const options = {
    onProgress: (message, done, total) => {
      const progress = message + " · " + Math.floor((done / total) * 100) + "%";
      if (progress !== lastStatus) {
        self.postMessage({ progress });
        lastStatus = progress;
      }
    },
  };
  try {
    const result =
      kind === "map"
        ? await forecastSpatialRegion(
            params.region,
            params.date,
            params.event,
            params.model,
            { ...options, through: params.through },
          )
        : await forecastSection(params, options);
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({
      error: e?.message || "模式资料暂时不可用，请稍后重试。",
    });
  }
};
