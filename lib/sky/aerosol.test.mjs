import test from "node:test";
import assert from "node:assert/strict";
import { aerosolGrade } from "./aerosol.mjs";

test("每个 AOD 分界值及其两侧归入对应等级", () => {
  const samples = [
    [0, "高级水晶"], [0.099, "高级水晶"],
    [0.1, "水晶"], [0.199, "水晶"],
    [0.2, "准水晶"], [0.299, "准水晶"],
    [0.3, "一般"], [0.399, "一般"],
    [0.4, "小污"], [0.499, "小污"],
    [0.5, "大污"], [1.5, "大污"],
  ];
  for (const [value, label] of samples) {
    assert.equal(aerosolGrade(value), label);
    assert.equal(aerosolGrade(value.toFixed(3)), label);
  }
});

test("缺测与无效 AOD 不产生等级", () => {
  for (const value of [null, undefined, "", " ", "—", false, -0.1, NaN, Infinity]) {
    assert.equal(aerosolGrade(value), null);
  }
});
