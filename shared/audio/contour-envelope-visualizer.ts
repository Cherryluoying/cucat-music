/**
 * 轮廓包络频谱可视化（SVG）
 * 从 headphone-decoration 组件抽取的纯算法层：
 * - 沿贝塞尔曲线采样基线点与法线
 * - 用频段能量沿法线方向位移，生成闭合包络带
 * - 输出 SVG path 字符串（d 属性）
 *
 * 不依赖 Canvas，不影响 audio-visualizations.js / AudioVisualizer.vue。
 */

type Point = { x: number; y: number };
type Contour = Point & { u: number; nx: number; ny: number };
type EnvelopeOptions = {
  startU: number; endU: number; radius: number; fadeIn: number; fadeOut: number;
  maxAmplitude: number; archBias?: (u: number) => number;
};
type Section = { key: string; base: Contour[]; selectBands?: (bands: number[]) => number[]; envelope: EnvelopeOptions };

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function evalCubic(segment: Point[], t: number) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const a = mt2 * mt;
  const b = 3 * mt2 * t;
  const c = 3 * mt * t2;
  const d = t2 * t;
  return {
    x: a * segment[0].x + b * segment[1].x + c * segment[2].x + d * segment[3].x,
    y: a * segment[0].y + b * segment[1].y + c * segment[2].y + d * segment[3].y,
  };
}

export function evalQuadratic(p0: Point, p1: Point, p2: Point, t: number) {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

export function sampleCubicChain(segments: Point[][], count: number, normalSign: number, lockEndHorizontal = false) {
  const denseSteps = 90;
  const dense = [];
  for (let s = 0; s < segments.length; s += 1) {
    const startStep = s === 0 ? 0 : 1;
    for (let i = startStep; i <= denseSteps; i += 1) {
      dense.push(evalCubic(segments[s], i / denseSteps));
    }
  }

  const cumulative = [0];
  for (let i = 1; i < dense.length; i += 1) {
    const dx = dense[i].x - dense[i - 1].x;
    const dy = dense[i].y - dense[i - 1].y;
    cumulative.push(cumulative[i - 1] + Math.hypot(dx, dy));
  }
  const totalLength = cumulative[cumulative.length - 1] || 1;

  const points: (Point & { u: number })[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i += 1) {
    const u = i / Math.max(count - 1, 1);
    const target = u * totalLength;
    while (cursor < cumulative.length - 2 && cumulative[cursor + 1] < target) {
      cursor += 1;
    }
    const segLen = cumulative[cursor + 1] - cumulative[cursor] || 1;
    const ratio = clamp((target - cumulative[cursor]) / segLen, 0, 1);
    points.push({
      x: dense[cursor].x + (dense[cursor + 1].x - dense[cursor].x) * ratio,
      y: dense[cursor].y + (dense[cursor + 1].y - dense[cursor].y) * ratio,
      u,
    });
  }

  return points.map((point, index) => {
    if (lockEndHorizontal && index === points.length - 1) {
      return { ...point, nx: 0, ny: -normalSign };
    }
    const prev = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      ...point,
      nx: (dy / len) * normalSign,
      ny: (-dx / len) * normalSign,
    };
  });
}

export function generateSmoothOpenPath(points: Point[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  const cmds = [`M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`];
  for (let i = 1; i < points.length - 1; i += 1) {
    const current = points[i];
    const next = points[i + 1];
    const midX = (current.x + next.x) * 0.5;
    const midY = (current.y + next.y) * 0.5;
    cmds.push(
      `Q ${current.x.toFixed(2)} ${current.y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`
    );
  }
  const last = points[points.length - 1];
  cmds.push(`L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`);
  return cmds.join(" ");
}

export function generateSmoothClosedBand(base: Point[], displaced: Point[]) {
  if (!base.length || base.length !== displaced.length) return "";
  const cmds = [`M ${displaced[0].x.toFixed(2)} ${displaced[0].y.toFixed(2)}`];
  for (let i = 1; i < displaced.length - 1; i += 1) {
    const curr = displaced[i];
    const next = displaced[i + 1];
    cmds.push(
      `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${((curr.x + next.x) * 0.5).toFixed(2)} ${((curr.y + next.y) * 0.5).toFixed(2)}`
    );
  }
  const end = displaced[displaced.length - 1];
  cmds.push(`L ${end.x.toFixed(2)} ${end.y.toFixed(2)}`);

  const lastBase = base[base.length - 1];
  cmds.push(`L ${lastBase.x.toFixed(2)} ${lastBase.y.toFixed(2)}`);
  for (let i = base.length - 2; i > 0; i -= 1) {
    const curr = base[i];
    const prev = base[i - 1];
    cmds.push(
      `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${((curr.x + prev.x) * 0.5).toFixed(2)} ${((curr.y + prev.y) * 0.5).toFixed(2)}`
    );
  }
  cmds.push(`L ${base[0].x.toFixed(2)} ${base[0].y.toFixed(2)} Z`);
  return cmds.join(" ");
}

export function sampleInterpolatedBin(values: ArrayLike<number>, floatIndex: number) {
  const clamped = clamp(floatIndex, 0, values.length - 1);
  const low = Math.floor(clamped);
  const high = Math.min(values.length - 1, low + 1);
  const frac = clamped - low;
  return (Number(values[low]) || 0) * (1 - frac) + (Number(values[high]) || 0) * frac;
}

/**
 * 感知频段提取（对数分频 + 帧自适应对比度 + 邻居抑制）
 * 原样从耳机组件搬来，bandCount 参数化，默认 18。
 */
export function extractPerceptualBands(values: ArrayLike<number>, bandCount = 18) {
  if (!values.length) return new Array(bandCount).fill(0);
  const minFreq = 75;
  const maxFreq = 6200;
  const nyquist = 22050;
  const useDirectSpan = values.length < 96;

  let maxRaw = 0;
  const tilted = Array.from({ length: bandCount }, (_, b) => {
    const t = bandCount === 1 ? 0 : b / (bandCount - 1);
    let raw = 0;
    if (useDirectSpan) {
      raw = sampleInterpolatedBin(values, t * (values.length - 1));
    } else {
      const tLow = Math.max(0, t - 0.45 / (bandCount - 1));
      const tHigh = Math.min(1, t + 0.45 / (bandCount - 1));
      const binLow = ((minFreq * (maxFreq / minFreq) ** tLow) / nyquist) * (values.length - 1);
      const binHigh = ((minFreq * (maxFreq / minFreq) ** tHigh) / nyquist) * (values.length - 1);
      let peak = 0;
      let sum = 0;
      const samples = 5;
      for (let s = 0; s < samples; s += 1) {
        const val = sampleInterpolatedBin(
          values,
          binLow + ((binHigh - binLow) * s) / (samples - 1)
        );
        peak = Math.max(peak, val);
        sum += val;
      }
      raw = peak * 0.72 + (sum / samples) * 0.28;
    }
    const tilt = 0.84 + 0.42 * t;
    const val = raw * tilt;
    if (val > maxRaw) maxRaw = val;
    return val;
  });

  const activity = clamp((maxRaw - 26) / 88, 0, 1);
  if (activity <= 0.01) return new Array(bandCount).fill(0);

  const sorted = tilted.slice().sort((a, b) => a - b);
  const lowRef = sorted[Math.floor(sorted.length * 0.22)] || 0;
  const highRef = sorted[Math.floor(sorted.length * 0.92)] || 1;
  const span = Math.max(18, highRef - lowRef);

  const contrasted = tilted.map((val) => {
    const norm = clamp((val - lowRef) / span, 0, 1);
    return Math.pow(norm, 1.15) * activity;
  });

  const neighborWeights = [0.12, 0.2, 0.18, 0, 0.18, 0.2, 0.12];
  const prominentBands = contrasted.map((energy, b) => {
    let localFloor = 0;
    let weightSum = 0;
    for (let offset = -3; offset <= 3; offset += 1) {
      const idx = b + offset;
      if (idx >= 0 && idx < bandCount) {
        const w = neighborWeights[offset + 3];
        localFloor += contrasted[idx] * w;
        weightSum += w;
      }
    }
    const bed = weightSum > 0 ? localFloor / weightSum : 0;
    const prominence = Math.max(0, energy - bed * 0.52);
    const scale = Math.max(0.22, 1 - bed * 0.42);
    return clamp((prominence / scale) * 1.18, 0, 1);
  });

  return prominentBands.map((val, b) => {
    const left = b > 0 ? prominentBands[b - 1] : 0;
    const right = b < bandCount - 1 ? prominentBands[b + 1] : 0;
    const neighborMax = Math.max(left, right);
    if (neighborMax > val && neighborMax > 0.05) {
      return val * 0.28;
    }
    return val;
  });
}

export function evaluateBellCurve(u: number, bandValues: ArrayLike<number>, startU: number, endU: number, radius: number) {
  const count = bandValues.length;
  if (!count) return 0;
  let cubicSum = 0;
  for (let i = 0; i < count; i += 1) {
    const amp = bandValues[i];
    if (amp <= 0.005) continue;
    const center = count === 1 ? (startU + endU) * 0.5 : startU + ((endU - startU) * i) / (count - 1);
    const dist = Math.abs(u - center);
    if (dist >= radius) continue;
    const lobe = Math.cos((Math.PI * 0.5 * dist) / radius);
    const contribution = amp * Math.pow(lobe, 2.35);
    cubicSum += contribution * contribution * contribution;
  }
  return Math.cbrt(cubicSum);
}

export function smoothTaper(u: number, fadeInEnd: number, fadeOutStart: number) {
  if (u <= 0 || u >= 1) return 0;
  let w = 1;
  if (u < fadeInEnd) {
    const s = Math.sin((Math.PI * 0.5 * u) / fadeInEnd);
    w *= s * s;
  }
  if (u > fadeOutStart) {
    const s = Math.sin((Math.PI * 0.5 * (1 - u)) / (1 - fadeOutStart));
    w *= s * s;
  }
  return w;
}

export function buildCurveEnvelope(basePoints: Contour[], bandValues: number[], options: EnvelopeOptions) {
  const { startU, endU, radius, fadeIn, fadeOut, maxAmplitude, archBias } = options;
  let peakDisp = 0;
  const displaced = basePoints.map((point) => {
    const windowWeight = smoothTaper(point.u, fadeIn, fadeOut);
    const bias = archBias ? archBias(point.u) : 1;
    const raw = evaluateBellCurve(point.u, bandValues, startU, endU, radius);
    const disp = raw * windowWeight * bias * maxAmplitude;
    if (disp > peakDisp) peakDisp = disp;
    return {
      x: point.x + point.nx * disp,
      y: point.y + point.ny * disp,
    };
  });
  if (peakDisp < 0.08) return "";
  return generateSmoothClosedBand(basePoints, displaced);
}

/**
 * 通用轮廓包络可视化器
 *
 * sections: [{
 *   key: string,                    // 输出字段名
 *   base: Array<{x,y,u,nx,ny}>,     // 采样后的基线点（含法线）
 *   selectBands?: (bands) => Array, // 从 18 段中挑/合并出本区域的频段
 *   envelope: { startU, endU, radius, fadeIn, fadeOut, maxAmplitude, archBias? }
 * }]
 */
export class ContourEnvelopeVisualizer {
  readonly sections: Section[];
  readonly threshold: number;
  constructor({ sections = [], threshold = 0.008 }: { sections?: Section[]; threshold?: number } = {}) {
    this.sections = sections;
    this.threshold = threshold;
  }

  build(bands: number[]) {
    const result: Record<string, string> = {};
    const active = bands.some((v) => v > this.threshold);
    for (const section of this.sections) {
      if (!active) {
        result[section.key] = "";
        continue;
      }
      const bandValues = section.selectBands ? section.selectBands(bands) : bands;
      result[section.key] = buildCurveEnvelope(section.base, bandValues, section.envelope);
    }
    return result;
  }
}
