export const aerosolGrades = [
  { min: 0, label: "高级水晶" },
  { min: 0.1, label: "水晶" },
  { min: 0.2, label: "准水晶" },
  { min: 0.3, label: "一般" },
  { min: 0.4, label: "小污" },
  { min: 0.5, label: "大污" },
];

export function aerosolGrade(aod) {
  if (typeof aod !== "number" && !(typeof aod === "string" && aod.trim())) {
    return null;
  }
  const value = Number(aod);
  if (!Number.isFinite(value) || value < 0) return null;
  return aerosolGrades.findLast(({ min }) => value >= min).label;
}
