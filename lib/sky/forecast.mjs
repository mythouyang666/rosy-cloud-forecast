export const origin = "https://sunsetbot.top";
export const events = {
  rise_1: "今天日出",
  set_1: "今天日落",
  rise_2: "明天日出",
  set_2: "明天日落",
};
export const categories = [
  "基本不烧",
  "微烧",
  "小烧",
  "小到中烧",
  "中到大烧",
  "大烧",
];
export function eventDate(event, now = new Date()) {
  return new Date(+now + (8 + (event.endsWith("_2") ? 24 : 0)) * 3600000)
    .toISOString()
    .slice(0, 10);
}
