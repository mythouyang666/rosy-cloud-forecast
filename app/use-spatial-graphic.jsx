"use client";
import { useEffect, useState } from "react";
const saved = new Map();

export function useSpatialGraphic(kind, params, revision = 0) {
  const key = kind + JSON.stringify(params);
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!kind) return;
    const entry = saved.get(key);
    if (entry && Date.now() - entry.time < 900000) {
      setState({ key, data: entry.data });
      return;
    }
    const worker = new Worker(new URL("spatial/forecast-worker.js?v=2", document.baseURI), {
      type: "module",
    });
    function fail(message) {
      setState({ key, error: "预报图暂缺。" + message });
      worker.terminate();
    }
    worker.onerror = () => fail("无法加载格点读取器，请刷新重试。");
    worker.onmessage = ({ data }) => {
      if (data.error) {
        fail(data.error);
        return;
      }
      if (data.progress) {
        setState({ key, progress: data.progress });
        return;
      }
      if (saved.size >= 12) saved.delete(saved.keys().next().value);
      saved.set(key, { time: Date.now(), data: data.result });
      setState({ key, data: data.result });
      worker.terminate();
    };
    setState({ key, progress: "正在读取模式起报资料…" });
    worker.postMessage({ kind, params });
    return () => worker.terminate();
  }, [key, kind, params, revision]);
  return state?.key === key ? state : {};
}
