// Sundqvist et al. cloud fraction as used by Open-Meteo for a pressure
// level without a native cloud-cover field. RH is a fraction, pressure is hPa.
// https://github.com/open-meteo/open-meteo/blob/main/Sources/App/Helper/Meteorology.swift
export function ecCloudFraction(rh, pressure) {
  if (!Number.isFinite(rh) || rh < 0 || rh > 1 || !(pressure > 0)) return null;
  const critical = 0.7 + 0.2 * Math.exp(1 - Math.pow(1013.25 / pressure, 4));
  return Math.max(0, 1 - Math.sqrt((1 - rh) / (1 - critical)));
}
