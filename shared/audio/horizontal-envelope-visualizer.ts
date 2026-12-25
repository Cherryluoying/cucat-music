import {
  evaluateBellCurve,
  smoothTaper,
  generateSmoothClosedBand,
  generateSmoothOpenPath,
} from "./contour-envelope-visualizer.ts";

/**
 * 水平直线包络带
 * 基线：y = height / 2 的水平线
 * 位移方向：垂直（上下对称）
 *
 * 返回 { fill, stroke }：
 *   fill   —— 上下对称的闭合包络带（填充用）
 *   stroke —— 上边沿单曲线（描边用，视觉更接近 wave 细线）
 */
export function buildHorizontalEnvelope(bands: ArrayLike<number>, options: Partial<Record<"width" | "height" | "count" | "startU" | "endU" | "radius" | "fadeIn" | "fadeOut" | "maxAmplitude" | "baselineY", number>> = {}) {
  const {
    width = 300, height = 40, count = 384,
    startU = 0.02, endU = 0.98, radius = 0.0105,
    fadeIn = 0.05, fadeOut = 0.95, maxAmplitude = 14,
    baselineY = height / 2,
  } = options;

  const mid = baselineY;
  const upper = [];
  const lower = [];

  for (let i = 0; i < count; i += 1) {
    const u = i / (count - 1);
    const windowWeight = smoothTaper(u, fadeIn, fadeOut);
    const raw = evaluateBellCurve(u, bands, startU, endU, radius);
    const amp = raw * windowWeight * maxAmplitude;
    upper.push({ x: u * width, y: mid - amp });
    lower.push({ x: u * width, y: mid + amp });
  }

  // 中线采样点，长度和 upper/lower 一致，供 generateSmoothClosedBand 用
  const midLine = Array.from({ length: count }, (_, i) => ({
    x: (i / (count - 1)) * width,
    y: mid,
  }));

  return {
    fill: generateSmoothClosedBand(lower, upper),         // 上下对称（原有）
    upperFill: generateSmoothClosedBand(midLine, upper),  // 上边沿 → 中线
    lowerFill: generateSmoothClosedBand(midLine, lower),  // 下边沿 → 中线
    stroke: generateSmoothOpenPath(upper),                // 上边沿单曲线（原有）
    lowerStroke: generateSmoothOpenPath(lower),           // 下边沿单曲线
  };
}
